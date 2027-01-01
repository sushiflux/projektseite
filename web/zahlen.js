// The numbers of the overview as small cards or as a ring, instead of the bar. Either one is drawn over the bar and its
// words: those stay where they are, unseen, give every area its size and carry the text for screen readers, so nothing
// moves when the display changes. Everything goes into the page as text only.
window.ProjektZahlen = function (H) {
  'use strict';
  const { el, icon, str, sec, partsOf, field, fields, stateSign } = H;
  const doc = document, root = doc.documentElement;
  const SVG = 'http://www.w3.org/2000/svg';
  const GROUPS = ['dringend', 'luecke', 'ende', 'update'];
  // the column of a state, the same in every project
  const COLUMN = { o: 1, b: 2, f: 3, r: 2 };
  // what a state is called in an address
  const FILTER_KEY = { o: 'offen', b: 'arbeit', f: 'fertig' };
  const LABELS = { mockups: 'Mockups', changelog: 'Changelog', roadmap: 'Roadmap', sicherheit: 'Sicherheit' };

  // the wording where there is little room
  const SHORT = { b: 'Arbeit', never: 'nie geprüft', part: 'kein Fund', failed: 'gescheitert', gone: 'kein Prüfer', unread: 'unlesbar', old: 'veraltet', wait: 'nichts zu tun' };
  const wording = (word, short) => (short ? [el('span', { c: 'long', t: word }), el('span', { c: 'short', t: short })] : [doc.createTextNode(word)]);

  /** What the security row says in words where it has no plain numbers. */
  const saying = (node, s) => node.querySelector(s.kind === 'loading' ? '.words > .w' : '.words > .wx');
  /** The sentence in two pieces, so that the second can be left out where there is little room. */
  function sentence(said) {
    const bold = said.querySelector('b');
    const all = said.textContent;
    const first = bold ? bold.textContent : all;
    return [first, all.slice(first.length)];
  }

  // ---------- "Ziffern": every number a small card ----------
  const length = (n) => (String(n).length > 3 ? ' wide' : String(n).length === 3 ? ' tri' : '');
  const card = (state, col, n, word) => el('span', { c: 'nc ' + state + ' c' + col + (n ? '' : ' null') + length(n), k: state },
    [el('b', { t: String(n) }), el('span', { c: 'wd' }, wording(word, state === 's-b' ? SHORT.b : null))]);
  const box = (cols, cls, kids) => el('span', { c: 'ncs n' + cols + (cls ? ' ' + cls : ''), k: 'ncs', a: { 'aria-hidden': 'true' } }, [el('span', { c: 'ng', k: 'ng' }, kids)]);
  // how a sentence of the security row looks: good, to be doubted, never checked
  const TONE = { good: 's-f', failed: 'doubt', gone: 'doubt', unread: 'doubt', old: 'doubt', never: 'never' };

  function cards(node, kind, p) {
    if (kind !== 'sicherheit') return box(3, '', partsOf(kind, p).map((x) => card('s-' + x.s, COLUMN[x.s], x.shown === undefined ? x.n : x.shown, x.word)));
    const s = sec.look(p.ordner);
    // "Support endet" has a column only while some project has such a finding
    const groups = sec.hasEnde() ? GROUPS : GROUPS.filter((g) => g !== 'ende');
    const marks = ['threat', s.stale ? 'stale' : '', s.partial ? 'unsure' : '', s.run ? 'checking' : ''].filter(Boolean).join(' ');
    const said = saying(node, s);
    if (!said) return box(groups.length, marks, groups.map((g, i) => card('k-' + g, i + 1, s.z[g], sec.word(g, s.z[g]))));
    // a failed check still shows what is urgent
    const urgent = node.querySelector('.words > .k-dringend:not(.null)') ? card('k-dringend', 1, s.z.dringend, sec.word('dringend', s.z.dringend)) : null;
    const [first, more] = sentence(said);
    const drawing = said.querySelector('svg');
    return box(groups.length, marks, [urgent, el('span', { c: 'nc say ' + (TONE[s.kind] || '') + (urgent ? ' after' : ''), k: 'say' }, [
      drawing ? drawing.cloneNode(true) : null,
      el('span', {}, [el('b', {}, wording(first, SHORT[s.kind] || null)), more ? el('span', { c: 'more', t: more }) : null])])]);
  }

  /**
   * The numbers on their own, for the page of a project: no bar lies under them, so they are read out themselves.
   * All fields of a row have the same size. words: for security the row that says in words where there are no plain
   * numbers. filter: { name, chosen } makes every field a button that narrows the list of its tile.
   */
  function plate(kind, p, words, filter) {
    let drawn;
    if (kind !== 'sicherheit') {
      drawn = fields(partsOf(kind, p).map((x) => field(filter, FILTER_KEY[x.s], 's-' + x.s, x.shown === undefined ? x.n : x.shown, wording(x.word, x.s === 'b' ? SHORT.b : null), FILTER_KEY[x.s] ? stateSign(FILTER_KEY[x.s]) : null)));
    } else if (!sec.fielded(sec.look(p.ordner))) {
      // no plain numbers: one sentence says how things stand
      drawn = cards(words, kind, p);
      drawn.removeAttribute('aria-hidden');
    } else {
      const s = sec.look(p.ordner);
      drawn = sec.fields(s, filter, s.run ? 'checking' : s.partial ? 'unsure' : s.stale ? 'stale' : '');
    }
    return el('div', { c: 'tnum', k: 'tnum' }, [drawn]);
  }

  // ---------- "Ring" ----------
  const svg = (tag, attrs, kids) => {
    const e = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) e.setAttribute(name, value);
    for (const kid of kids || []) e.append(kid);
    return e;
  };
  const circle = (cls, extra) => svg('circle', Object.assign({ class: cls, cx: 22, cy: 22, r: 18.5, pathLength: 100 }, extra));
  /**
   * shares: [state class, size] drawn as parts of the circle; without any, a track says how things stand: plain,
   * dashed (nothing to show) or broken (the result cannot be trusted).
   */
  function drawing(shares, frame) {
    const sum = shares.reduce((n, x) => n + x[1], 0);
    const gap = shares.filter((x) => x[1] > 0).length > 1 ? 2.4 : 0;
    const arcs = [];
    let at = 0;
    for (const [state, n] of sum ? shares : []) {
      if (!n) continue;
      const length = n / sum * 100, shown = Math.max(1.6, length - gap);
      const dash = { 'stroke-dasharray': shown.toFixed(2) + ' ' + (100 - shown).toFixed(2), 'stroke-dashoffset': (-at).toFixed(2) };
      // a thin edge around every part, so that yellow and orange are seen on white
      arcs.push(circle('edge ' + state, dash), circle('arc ' + state, dash));
      at += length;
    }
    return svg('svg', { viewBox: '0 0 44 44', 'aria-hidden': 'true', focusable: 'false' }, [
      ...(sum ? [] : [circle('track ' + (frame || 'plain'))]), svg('g', { transform: 'rotate(-90 22 22)' }, arcs)]);
  }
  const ring = (shares, center, frame, mark) => el('span', { c: 'ring' + (mark ? ' ' + mark : ''), k: 'ring' }, [drawing(shares, frame), el('span', { c: 'rc' }, [center])]);
  const text = (t) => doc.createTextNode(t);
  /** A number and a word; short is the wording where there is little room. */
  const phrase = (cls, n, word, short) => el('span', { c: 'phr ' + cls, k: 'phr ' + cls }, [
    n === null ? null : el('b', { t: String(n) }), n === null ? null : text(' '), ...wording(word, short)]);
  const view = (drawn, words) => el('span', { c: 'ringview', k: 'ringview', a: { 'aria-hidden': 'true' } }, [drawn, el('span', { c: 'says', k: 'says' }, words)]);

  /** Whole percent of what is done; 100 only when all is, never 0 once something is. */
  const percent = (done, all) => (done === all ? 100 : Math.min(99, Math.max(done ? 1 : 0, Math.floor(done * 100 / all))));

  /** Mockups, changelog, roadmap: how much is done, and in words what is still open. */
  function progress(kind, p) {
    const parts = partsOf(kind, p);
    const of = (s) => (parts.find((x) => x.s === s) || { n: 0 }).n;
    // older mockup pages only tell "open" and a total
    const rest = parts.find((x) => x.s === 'r');
    const all = rest ? rest.shown : parts.reduce((n, x) => n + x.n, 0);
    if (!all) {
      return view(ring([], text('–'), 'dashed'), [kind === 'changelog' ? phrase('dim', null, 'noch keine Version', 'noch keine') : phrase('dim', null, 'noch nichts')]);
    }
    const open = of('o'), busy = of('b');
    const words = open ? phrase('', open, 'offen') : busy ? phrase('', busy, 'in Arbeit', SHORT.b)
      : rest ? phrase('dim', null, 'nichts offen') : phrase('dim', null, 'alles fertig', 'fertig');
    if (rest) return view(ring([], text(String(all)), 'plain'), [words]);
    const done = of('f');
    return view(ring([['s-f', done], ['s-b', busy], ['s-o', open]], done === all ? icon('check', 'done') : text(percent(done, all) + '%'), null, done === all ? 'thin' : ''), [words]);
  }

  /** Security has no share that is done: the ring shows what the findings are made of, the sign in it how it stands. */
  function security(node, p) {
    const s = sec.look(p.ordner);
    const z = s.z, top = GROUPS.find((g) => z[g]);
    const said = saying(node, s);
    // what the circle is made of, the sign in it, its empty track, and whether it is drawn thin
    let shares = [], center, frame = null, thin = false;
    if (s.kind === 'loading' || s.kind === 'never') { center = text('–'); frame = 'dashed'; }
    // a failed or old check is a broken ring, never a full one
    else if (s.stale) { center = sec.icon(s.kind === 'old' ? 'old' : 'warn', 'doubt'); frame = 'broken'; }
    else if (s.kind === 'good') { shares = [['s-f', 1]]; center = sec.icon('good', 'fine'); thin = true; }
    // only the vendor can do something: calm, but no full green circle
    else if (s.kind === 'wait') { shares = [['k-wait', 1]]; center = sec.icon('shield'); thin = true; }
    else if (s.kind === 'part' || !top) { center = sec.icon('shield'); frame = 'plain'; }
    else { shares = [...GROUPS.map((g) => ['k-' + g, z[g]]), ['k-wait', z.hersteller]]; center = sec.icon(top, 'k-' + top); thin = top === 'update'; }
    // while a check runs the ring is one quiet grey circle, like the bar
    if (s.run) { shares = [['k-run', 1]]; thin = false; }
    const drawn = ring(shares, center, frame, [thin ? 'thin' : '', s.partial ? 'unsure' : '', s.run ? 'checking' : ''].filter(Boolean).join(' '));

    const urgent = z.dringend ? phrase('alarm', z.dringend, 'dringend') : null;
    if (!said) {
      const g = top || 'dringend';
      const word = g === 'ende' ? 'Support endet' : sec.word(g, z[g]);
      return view(drawn, [phrase(g === 'dringend' && z[g] ? 'alarm' : g === 'update' ? 'dim' : '', z[g], word, g === 'ende' ? 'Support' : null)]);
    }
    const [first] = sentence(said);
    const short = SHORT[s.kind] || null;
    const cls = s.stale ? 'warn' : s.kind === 'loading' ? 'dim' : '';
    return view(drawn, [phrase(cls, null, first, short), s.kind === 'failed' ? urgent : null]);
  }

  /** Lays the chosen display over the bar of one area; "balken" and areas without a bar stay as they are. */
  function dress(node, kind, p, display) {
    const bars = node.querySelector('.bars');
    if (!bars || (display !== 'ziffern' && display !== 'ring')) return node;
    bars.append(display === 'ziffern' ? cards(node, kind, p) : kind === 'sicherheit' ? security(node, p) : progress(kind, p));
    return node;
  }

  // ---------- "Ring": every number of an area on hover and keyboard focus, laid over the page ----------
  // dismissed: the area whose numbers were closed with Escape; they stay away until pointer or focus leaves it
  /** A note without the part that the words of its row say already. */
  const noteText = (note) => [...note.childNodes].filter((n) => !(n.nodeType === 1 && n.getAttribute('aria-hidden'))).map((n) => n.textContent).join('').trim();
  let tip = null, at = null, dismissed = null;
  function hide() {
    if (tip) tip.hidden = true;
    at = null;
  }
  /** Above the area, or below it where there is no room. */
  function place() {
    const r = at.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(r.left, root.clientWidth - t.width - 8)) + 'px';
    tip.style.top = (r.top - t.height - 6 >= 8 ? r.top - t.height - 6 : r.bottom + 6) + 'px';
  }
  function show(row) {
    if (row === dismissed) return;
    // the small cards have a box of their own
    if (row.tagName !== 'A' || !row.closest('.ovbody.anz-ring') || row.closest('.v-small')) { hide(); return; }
    const words = [...row.querySelectorAll('.words > .w')].map((w) => w.textContent.trim());
    const note = row.querySelector('.zt small');
    const name = row.closest('.tile').querySelector('.name');
    if (!tip) {
      tip = el('div', { c: 'numtip', a: { 'aria-hidden': 'true' } });
      doc.body.append(tip);
    }
    tip.replaceChildren(el('b', { t: LABELS[row.dataset.row] + (name ? ', ' + str(name.getAttribute('title') || name.textContent) : '') }),
      el('span', { t: words.join(' · ') }), ...(note && noteText(note) ? [el('small', { t: noteText(note) })] : []));
    tip.hidden = false;
    at = row;
    place();
  }
  /** Scrolling and resizing: the numbers of the focused area follow it (the keyboard scrolls to what it reaches). */
  function follow() {
    if (!at) return;
    if (at === doc.activeElement) place(); else hide();
  }
  /** After the page has been painted anew. */
  function sync() {
    if (!at) return;
    if (at.isConnected) show(at); else hide();
  }
  const rowAt = (e) => (e.target.closest ? e.target.closest('.zl') : null);
  const enter = (e) => {
    const row = rowAt(e);
    if (row !== dismissed) dismissed = null;
    if (row) show(row); else hide();
  };
  // where the pointer was last seen: content scrolling under a resting pointer reports it anew, which is no movement
  // and must not take the numbers of the focused area away
  let px = -1, py = -1;
  const moved = (e) => {
    const other = e.clientX !== px || e.clientY !== py;
    px = e.clientX;
    py = e.clientY;
    return other;
  };
  doc.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'touch' && (moved(e) || !at || at !== doc.activeElement)) enter(e);
  });
  doc.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') moved(e); }, { passive: true });
  doc.addEventListener('focusin', enter);
  doc.addEventListener('focusout', (e) => { if (rowAt(e) === dismissed) dismissed = null; hide(); });
  doc.addEventListener('click', hide, true);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && at) { dismissed = at; hide(); } });
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
  doc.addEventListener('pointerleave', () => { dismissed = null; hide(); });

  return { dress, plate, sync, noteText };
};
