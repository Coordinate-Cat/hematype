// Hematype figures: draws a function with box-drawing characters. What goes in is on the left, what comes
// out on the right, services come in from above and failures drop out below.
// Shared by the page (as a plain script) and by the command line tool (through Node's vm).
//
// A drawing is a list of lines, a line is a list of [style, text] pieces, and every character is one cell wide.
// Styles: '' plain, ns, name, hit (fits the query), flow (a line that carries a hit), line, dim, key, svc, err.
(function (root) {
  'use strict';
  const H = root.Hema;

  const WORD = [
    '╻ ╻┏━╸┏┳┓┏━┓╺┳╸╻ ╻┏━┓┏━╸',
    '┣━┫┣╸ ┃┃┃┣━┫ ┃ ┗┳┛┣━┛┣╸ ',
    '╹ ╹┗━╸╹ ╹╹ ╹ ╹  ╹ ╹  ┗━╸'];
  const DROP = [
    '      ▗▖      ',
    '     ▟██▙     ',
    '    ▟████▙    ',
    '   ▟██████▙   ',
    ' ━━████████━━►',
    '   ▜██████▛   ',
    '    ▀████▀    '];

  // Names in Blood's prelude need no `std.` in front.
  const PRE = /\bstd\.(Ordering|Option|Result|Atomic|Malformed|Mutex|NotFound|Shared|Box|Map|Set|Vec|Default|Eq|Hash|Ord|Clone|Copy|Discard|Portable|Shareable|Show|Storable)\b/g;
  const short = s => s.replace(PRE, '$1');

  const len = segs => segs.reduce((n, s) => n + s[1].length, 0);
  const pad = n => ['', ' '.repeat(Math.max(0, n))];

  // Breaks pieces into lines of at most `w` cells, after a comma, a space or an opening bracket where it can.
  function wrap(segs, w) {
    const out = [];
    let line = [], n = 0;
    const words = [];
    for (const [c, t] of segs) for (const x of t.match(/\s+|[^\s,(<{]*[,(<{]*/g)) if (x) words.push([c, x]);
    const flush = () => { while (line.length && /^\s*$/.test(line[line.length - 1][1])) line.pop(); out.push(line); line = []; n = 0; };
    for (let [c, x] of words) {
      if (n + x.length > w && n) flush();
      if (!n && out.length && /^\s+$/.test(x)) continue;
      while (x.length > w) { out.push([[c, x.slice(0, w)]]); x = x.slice(w); }
      const p = line[line.length - 1];
      if (p && p[0] === c) p[1] += x; else line.push([c, x]);
      n += x.length;
    }
    if (line.length) flush();
    return out.length ? out : [[]];
  }

  const modes = (c, s) => short(s).split(/\b((?:mut|move|view|fails) )/).filter(Boolean).map(t => [/^(mut|move|view|fails) $/.test(t) ? 'key' : c, t]);
  const label = (p, c) => [...(p.m ? [['key', p.m + ' ']] : []), ...(p.n ? [[c, p.n + ': ']] : []), ...modes(c, p.s), ...(p.d !== undefined ? [['dim', ' = ' + (p.d.length > 28 ? '…' : p.d)]] : [])];
  const nameOf = f => { const i = f.n.lastIndexOf('.') + 1; return [['ns', f.n.slice(0, i)], ['name', f.n.slice(i)]]; };

  // The marks between a value and the function: heavy when it fits the query, dashed when it can be left out.
  function wire(p, hit) {
    const c = hit ? 'flow' : 'line', bar = hit ? '━' : p.d !== undefined ? '┄' : '─';
    return { c, bar, back: p.m === 'mut' };
  }

  // `x` is a search result, or { f } for a function on its own.
  function figure(x, width) {
    const f = x.f, hits = new Set(x.map || []), w = width || 80;
    const name = nameOf(f), inner = len(name) + 2;
    const ins = f.p.map((p, i) => ({ p, hit: hits.has(i), t: label(p, hits.has(i) ? 'hit' : '') }));
    const out = f.rs ? modes(x.ret ? 'hit' : '', f.rs) : null;
    const L = ins.length ? Math.max(...ins.map(i => len(i.t))) + 1 : 0, left = L ? L + 2 : 0;
    const svc = f.e.length ? ['needs ', f.e.map(short).join(', '), 'svc'] : null;
    const err = f.x.length ? ['fails ', f.x.map(short).join(', '), 'err'] : null;
    const total = left + inner + 2 + (out ? 4 + len(out) : 0);
    const rows = [];
    const side = (at, lead, s) => wrap([['dim', s[0]], [s[2], s[1]]], w - at - 3).forEach((l, i) => rows.push([pad(at), ['line', i ? '   ' : lead], ...l]));

    if (total <= w) {
      const n = Math.max(1, ins.length), mid = (n - 1) >> 1;
      const edge = (a, port, b) => rows.push([pad(left), ['line', a + '─' + port + '─'.repeat(inner - 2) + b]]);
      if (svc) side(left + 2, '╭╌ ', svc);
      edge('┌', svc ? '┴' : '─', '┐');
      for (let i = 0; i < n; i++) {
        const row = [];
        if (ins[i]) {
          const { c, bar, back } = wire(ins[i].p, ins[i].hit);
          row.push(pad(L - 1 - len(ins[i].t)), ...ins[i].t, pad(1), [c, (back ? '◄' : bar) + bar + (ins[i].hit ? '┥' : '┤')]);
        } else row.push(pad(left), ['line', '│']);
        if (i === mid) row.push(pad(1), ...name, pad(1)); else row.push(pad(inner));
        if (i === mid && out) row.push([x.ret ? 'flow' : 'line', x.ret ? '┝━► ' : '├─► '], ...out);
        else row.push(['line', '│']);
        rows.push(row);
      }
      edge('└', err ? '┬' : '─', '┘');
      if (err) side(left + 2, '╰╌ ', err);
      return rows;
    }

    // Too wide for that: the same parts, one under another.
    const rule = '─'.repeat(Math.max(1, Math.min(w, inner + 2) - 3));
    const part = (lead, t) => wrap(t, w - 6).forEach((l, i) => rows.push([i ? ['line', '│     '] : lead, ...l]));
    if (svc) side(2, '╭╌ ', svc);
    rows.push([['line', '┌─' + (svc ? '┴' : '─') + rule]]);
    wrap(name, w - 2).forEach(l => rows.push([['line', '│ '], ...l]));
    for (const i of ins) {
      const { c, bar, back } = wire(i.p, i.hit);
      part([c, (i.hit ? '┝' : '├') + '◄' + bar + (back ? '►' : bar) + '  '], i.t);
    }
    if (out) part([x.ret ? 'flow' : 'line', x.ret ? '┝━━►  ' : '├──►  '], out);
    rows.push([['line', '└─' + (err ? '┬' : '─') + rule]]);
    if (err) side(2, '╰╌ ', err);
    return rows;
  }

  // One line for a list: `s: str, sep: str ━► Vec<str>`.
  function flow(x) {
    const f = x.f, hits = new Set(x.map || []), out = [];
    f.p.forEach((p, i) => { if (i) out.push(['dim', ', ']); out.push(...label(p, hits.has(i) ? 'hit' : '')); });
    if (!f.p.length) out.push(['dim', '()']);
    if (f.rs) out.push([x.ret ? 'flow' : 'line', x.ret ? ' ━► ' : ' ─► '], ...modes(x.ret ? 'hit' : '', f.rs));
    if (f.e.length) out.push(['dim', '  needs '], ['svc', f.e.map(short).join(', ')]);
    if (f.x.length) out.push(['dim', '  fails '], ['err', f.x.map(short).join(', ')]);
    return out;
  }

  // What the query asked for, around a function that isn't there.
  function missing(q, width) {
    const type = t => short(H.show(t));
    const f = {
      n: q.words.length ? q.words.join(' ') + ' ?' : '?',
      p: (q.args || []).map((a, i) => ({ m: a.m, n: '', s: type(a.t) })),
      rs: q.ret ? type(q.ret) : '', e: q.needs || [], x: q.fails || [],
    };
    return figure({ f, map: f.p.map((_, i) => i), ret: true }, width)
      .map(l => l.map(([c, t]) => (c === 'line' ? [c, t.replace(/─/g, '╌').replace(/│/g, '╎')] : [c, t])));
  }

  // How close a result is, from 5 (fits as is) to 1.
  const level = x => Math.max(1, 5 - Math.floor((x.fit + 0.35) / 0.65));
  const meter = x => '■'.repeat(level(x)) + '□'.repeat(5 - level(x));

  // For terminals without these characters. One for one, so that nothing moves.
  const PLAIN = { '►': '>', '◄': '<', '■': '#', '□': '.', '…': '~', '×': 'x', '›': '>', '↑': '^', '↓': 'v', '·': '-', '—': '-', '–': '-', '’': "'" };
  const ascii = s => s.replace(/[─━┄╌═╸╺]/g, '-').replace(/[│┃╎┆║╻╹╷╵]/g, '|').replace(/[\u2500-\u257f]/g, '+').replace(/[\u2580-\u259f]/g, '#').replace(/[►◄■□…×›↑↓·—–’]/g, c => PLAIN[c]);

  root.Fig = { figure, flow, missing, meter, level, wrap, len, short, ascii, nameOf, WORD, DROP };
})(typeof globalThis !== 'undefined' ? globalThis : this);
