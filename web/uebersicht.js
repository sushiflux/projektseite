// The overview: all projects as rows, as tiles or with what matters first, and the one line above them that chooses
// the view, the display of the numbers, the filter and the sorting. The choice is part of the address and is remembered in the browser. The order on
// screen changes only when the user asks for it or loads the page again, never through a refresh in the background.
window.ProjektUebersicht = function (H) {
  'use strict';
  const { el, icon, str, sec, num, byName } = H;
  const doc = document;
  // value, words, short words on a phone (views: icon)
  const VIEWS = [['zeilen', 'Zeilen', 'rows'], ['kacheln', 'Kacheln', 'tiles'], ['wichtig', 'Wichtiges zuerst', 'first']];
  const DISPLAYS = [['balken', 'Balken', 'bars'], ['ziffern', 'Ziffern', 'digits'], ['ring', 'Ring', 'ring']];
  const SORTS = [['name', 'Name', 'Name'], ['zuletzt', 'Zuletzt bearbeitet', 'Zuletzt'], ['mockups', 'Offene Mockups', 'Mockups'], ['roadmap', 'Offene Roadmap', 'Roadmap'], ['sicherheit', 'Sicherheitslücken', 'Lücken'], ['updates', 'Updates', 'Updates']];
  const FILTERS = [['alle', 'Alle', 'Alle'], ['wartet', 'Wartet auf dich', 'Wartet'], ['luecken', 'Mit Lücken', 'Lücken'], ['offen', 'Offenes', 'Offen']];
  const PARTS = { ansicht: VIEWS, anzeige: DISPLAYS, sortiert: SORTS, zeige: FILTERS };
  const AREAS = ['mockups', 'changelog', 'roadmap', 'sicherheit'];
  const LABELS = { mockups: 'Mockups', changelog: 'Changelog', roadmap: 'Roadmap', sicherheit: 'Sicherheit' };
  const STORE = 'projektseite-uebersicht';
  const DAY_MS = 86400000;
  const NOTHING = { wartet: 'Gerade wartet nichts auf dich.', luecken: 'Gerade gibt es keine Lücke, die du schließen kannst.', offen: 'Gerade ist nirgends etwas offen.' };

  // ---------- the choice: address first, then this history entry, then what the browser remembers ----------
  let chosen = null, frozen = null, menuOpen = false;
  function stored() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  }
  function read() {
    const query = new URLSearchParams(location.search), kept = (history.state && history.state.ov) || stored();
    const out = {};
    for (const [key, options] of Object.entries(PARTS)) {
      const value = query.has(key) ? query.get(key) : kept[key];
      out[key] = options.some((o) => o[0] === value) ? value : options[0][0];
    }
    return out;
  }
  /** The address of a choice; defaults are left out, except the one a link is there to set. */
  function address(v, always) {
    const query = new URLSearchParams();
    for (const [key, options] of Object.entries(PARTS)) if (v[key] !== options[0][0] || key === always) query.set(key, v[key]);
    const s = query.toString();
    return '/' + (s ? '?' + s : '');
  }
  function keep(next, push) {
    chosen = next;
    const state = Object.assign({}, push ? null : history.state, { ov: next });
    try {
      if (push) history.pushState(state, '', address(next));
      else history.replaceState(state, '', address(next));
    } catch (e) { /* too many calls */ }
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch (e) { /* storage refused */ }
  }
  function state() {
    if (!chosen) keep(read(), false);
    return chosen;
  }
  /** Back or forward: the choice and the order are taken anew. */
  function forget() {
    chosen = frozen = null;
    menuOpen = false;
  }

  // ---------- filter and sorting ----------
  const figures = (p) => sec.figures(p.ordner);
  const openMockups = (p) => { const z = H.mockupNumbers(p); return z ? z.open : 0; };
  const openSteps = (p) => Number(p.roadmap && p.roadmap.zahlen && p.roadmap.zahlen.offen) || 0;
  const MATCH = {
    alle: () => true,
    wartet: (p) => !!p.liste || openMockups(p) > 0 || (figures(p) || {}).dringend > 0,
    luecken: (p) => { const z = figures(p); return !!z && z.dringend + z.luecke > 0; },
    offen: (p) => openSteps(p) > 0 || openMockups(p) > 0,
  };
  const touched = (p) => { const t = typeof p.zuletzt === 'string' ? Date.parse(p.zuletzt) : NaN; return Number.isNaN(t) ? null : t; };
  // what a sorting compares, the larger first; null where a project has nothing to say and goes to the end
  const VALUE = {
    name: () => [],
    zuletzt: (p) => { const t = touched(p); return t === null ? null : [t]; },
    mockups: (p) => { const z = H.mockupNumbers(p); return z ? [z.open, z.building || 0] : null; },
    roadmap: (p) => (p.roadmap && p.roadmap.zahlen ? [openSteps(p)] : null),
    sicherheit: (p) => { const z = figures(p); return z ? [z.dringend, z.luecke, z.hersteller] : null; },
    updates: (p) => { const z = figures(p); return z ? [z.update] : null; },
  };
  function order(projects, by) {
    return [...projects].sort((a, b) => {
      const x = VALUE[by](a), y = VALUE[by](b);
      if (!x !== !y) return x ? -1 : 1;
      for (let i = 0; x && i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return byName(a, b);
    });
  }
  /**
   * The projects to show. "rest" is the sorted list; in "Wichtiges zuerst" "top" holds what waits, in the order of the
   * head, filled up with the latest work (at least one, none once four are waiting).
   */
  function arrange(all, reason) {
    const v = state();
    const match = all.filter(MATCH[v.zeige]);
    const needsCheck = v.zeige === 'wartet' || v.zeige === 'luecken' || v.sortiert === 'sicherheit' || v.sortiert === 'updates' || v.ansicht === 'wichtig';
    const key = [v.ansicht, v.sortiert, v.zeige, needsCheck && sec.known()].join();
    if (!frozen || frozen.key !== key) {
      let top = [];
      if (v.ansicht === 'wichtig') {
        const rank = [...reason.keys()];
        const waiting = match.filter((p) => reason.has(p.pfad)).sort((a, b) => rank.indexOf(a.pfad) - rank.indexOf(b.pfad));
        const recent = order(match.filter((p) => !reason.has(p.pfad) && touched(p) !== null), 'zuletzt')
          .slice(0, waiting.length >= 4 ? 0 : Math.max(1, 3 - waiting.length));
        top = [...waiting, ...recent];
      }
      const rest = order(match.filter((p) => !top.includes(p)), v.sortiert);
      frozen = { key, top: top.map((p) => p.pfad), rest: rest.map((p) => p.pfad) };
    } else {
      // whatever is new joins at the end, nothing on the screen moves
      const known = new Set([...frozen.top, ...frozen.rest]);
      frozen.rest.push(...order(match.filter((p) => !known.has(p.pfad)), v.sortiert).map((p) => p.pfad));
    }
    const by = new Map(all.map((p) => [p.pfad, p]));
    const pick = (ids) => ids.map((id) => by.get(id)).filter(Boolean);
    return { top: pick(frozen.top), rest: pick(frozen.rest), reason };
  }

  // ---------- shared pieces ----------
  function ago(p) {
    const t = touched(p);
    if (t === null) return '';
    const day = (ms) => new Date(ms).setHours(0, 0, 0, 0);
    const n = Math.round((day(Date.now()) - day(t)) / DAY_MS);
    return n <= 0 ? 'heute' : n === 1 ? 'gestern' : 'vor ' + n + ' Tagen';
  }
  const agoNote = (p) => (state().sortiert === 'zuletzt' ? el('small', { c: 'ago', k: 'ago', t: ago(p) ? 'bearbeitet ' + ago(p) : 'ohne Datum' }) : null);
  const rowsOf = (p) => AREAS.map((kind) => num.dress(kind === 'sicherheit' ? sec.row(p) : H.row(kind, p), kind, p, state().anzeige));
  const marks = (p, reason) => { const w = reason.get(p.pfad); return w ? (w.urgent ? ' urgent' : ' waits') : ''; };
  const item = (p, attrs, tile) => el('li', { c: H.enter(), k: str(p.pfad), a: attrs }, [tile]);
  function flag(w) {
    if (w && w.urgent) return el('span', { c: 'flag urgent', k: 'flag' }, [icon('urgent'), 'dringend']);
    // its room is kept, so that news never push the name
    return el('span', { c: 'flag' + (w ? '' : ' unset'), k: 'flag', a: { 'aria-hidden': w ? null : 'true' }, t: 'wartet auf dich' });
  }

  // ---------- rows: one per project, the four areas in columns ----------
  const LEGEND = { open: ['s-o', 'offen'], work: ['s-b', 'in Arbeit'], done: ['s-f', 'fertig'] };
  // sorting, heading, legend
  const COLUMNS = [
    ['name', 'Projekt', []], ['mockups', 'Mockups', [LEGEND.open, LEGEND.work, LEGEND.done]], ['', 'Changelog', [LEGEND.open, LEGEND.done]],
    ['roadmap', 'Roadmap', [LEGEND.open, LEGEND.work, LEGEND.done]], ['sicherheit', 'Sicherheit', [['k-dringend', 'dringend'], ['k-luecke', 'Lücken'], ['k-update', 'Updates']]],
  ];
  const SUPPORT = ['k-ende', 'Support'];
  // the cards show zeros too, so their column names include "Support" where that column exists
  const withSupport = (legend) => (sec.hasEnde() ? [legend[0], legend[1], SUPPORT, legend[2]] : legend);
  const chips = (legend) => legend.map(([cls, word]) => el('span', { c: cls }, [el('i', { c: 'chip' }), word]));
  /** Over the legend of the bar, which keeps the room: one name above each column of cards. */
  const cardKey = (legend) => el('span', { c: 'cardkey' + (legend.length > 3 ? ' four' : ''), a: { 'aria-hidden': 'true' } },
    legend.map(([cls, word]) => el('span', { c: cls, t: word })));
  function column([sort, name, legend]) {
    const v = state();
    const active = !!sort && (v.sortiert === sort || (sort === 'sicherheit' && v.sortiert === 'updates'));
    const kids = [el('b', {}, [el('span', { t: name }), sort ? icon(sort === 'name' ? 'up' : 'down') : null]),
      legend.length ? el('span', { c: 'legend', a: { 'aria-hidden': 'true' } }, chips(legend)) : null,
      legend.length && v.anzeige === 'ziffern' ? cardKey(sort === 'sicherheit' ? withSupport(legend) : legend) : null];
    return el('div', { c: 'col', k: 'col-' + name, a: { role: 'columnheader', 'aria-sort': active ? (sort === 'name' ? 'ascending' : 'descending') : null } },
      [sort ? el('a', { c: 'colh', a: { href: address(Object.assign({}, v, { sortiert: sort }), 'sortiert'), 'data-ov': 'sortiert=' + sort } }, kids) : el('span', { c: 'colh' }, kids)]);
  }
  const rowHead = () => el('div', { c: 'rowhead', k: 'head', a: { role: 'row' } }, COLUMNS.map(column));
  function rowsView({ rest, reason }) {
    return el('div', { c: 'table', k: 'table', a: { role: 'table', 'aria-label': 'Projekte' } }, [rowHead(),
      el('ul', { c: 'tiles v-zeilen', k: 'list', a: { role: 'rowgroup' } }, rest.map((p) => item(p, { role: 'presentation' },
        el('div', { c: 'tile' + marks(p, reason), a: { role: 'row' } }, [
          el('div', { c: 'cell namecell', k: 'name', a: { role: 'cell' } }, [el('h2', {}, [H.nameLink(p)]), agoNote(p), H.originNote(p)]),
          ...rowsOf(p).map((node, i) => el('div', { c: 'cell', k: AREAS[i], a: { role: 'cell' } }, [node]))]))))]);
  }

  // ---------- tiles: two wide ones side by side, the logo as a field of its own ----------
  function tilesView({ rest, reason }) {
    return el('ul', { c: 'tiles v-kacheln', k: 'list', a: { 'aria-label': 'Projekte' } }, rest.map((p) => item(p, {},
      el('article', { c: 'tile' + marks(p, reason) }, [
        el('div', { c: 'bbrand', k: 'brand' }, [el('h2', {}, [H.nameLink(p)]), agoNote(p), H.originNote(p), flag(reason.get(p.pfad))]),
        el('div', { c: 'barea', k: 'areas' }, rowsOf(p))]))));
  }

  // ---------- what matters first ----------
  /** The whole content of a row in words: for screen readers and, in the small cards, on hover and focus. */
  function describe(node, p, tip) {
    if (node.tagName !== 'A') return node;
    const note = node.querySelector('.zt small');
    const words = [...node.querySelectorAll('.w, .nothing')].map((w) => w.textContent);
    // the security row has a sentence of its own where its words leave something out
    const own = node.getAttribute('aria-label');
    const text = own ? own.replace(/^[^:]*: /, '') : [...words, note ? num.noteText(note) : ''].filter(Boolean).join(', ');
    node.setAttribute('aria-label', LABELS[node.dataset.row] + ' von ' + p.ordner + ': ' + text);
    if (tip) node.setAttribute('data-tip', text);
    return node;
  }
  function lead(p, w) {
    if (!w) return ago(p) ? 'Hier hast du zuletzt gearbeitet.' : 'Hier wartet gerade nichts.';
    if (w.kind === 'changelog') return w.atPc ? 'Eine Liste wartet darauf, dass du sie am PC bestätigst.' : 'Eine Liste wartet darauf, dass du sie prüfst.';
    if (w.kind === 'mockups') { const n = openMockups(p); return n === 1 ? 'Ein Mockup wartet auf deine Wahl.' : n + ' Mockups warten auf deine Wahl.'; }
    const n = (figures(p) || {}).dringend;
    return n === 1 ? 'Ein dringender Befund sollte behoben werden.' : n + ' dringende Befunde sollten behoben werden.';
  }
  function next(p) {
    const step = p.naechstes && str(p.naechstes.titel) ? p.naechstes : null;
    const z = p.roadmap && p.roadmap.zahlen;
    const [label, text] = step ? [step.stand === 'arbeit' ? 'In Arbeit laut Roadmap' : 'Als Nächstes laut Roadmap', str(step.titel)]
      : ['Als Nächstes', !p.roadmap ? 'Keine Roadmap.' : z && !(z.offen || z.arbeit) ? 'Nichts Offenes in der Roadmap.' : '–'];
    return el('p', { c: 'c-next', k: 'next' }, [el('span', { t: label }), el('span', { t: text })]);
  }
  function big(p, reason) {
    const w = reason.get(p.pfad);
    // what is confirmed on the PC has nothing to open here
    const open = w && !w.atPc ? w : null;
    const [to, words] = !open ? (p.roadmap ? ['roadmap/', 'Roadmap ansehen'] : ['', 'Projekt öffnen'])
      : open.kind === 'sicherheit' ? ['sicherheit/', 'Befund ansehen'] : open.kind === 'changelog' ? ['changelog/', 'Liste prüfen'] : ['mockups/', 'Mockup ansehen'];
    const mark = w ? flag(w) : el('span', { c: 'flag last', k: 'flag', t: ago(p) ? 'zuletzt bearbeitet: ' + ago(p) : 'wartet nichts' });
    return item(p, {}, el('article', { c: 'tile' + marks(p, reason) }, [
      el('div', { c: 'c-head', k: 'head' }, [el('h3', {}, [H.nameLink(p)]), mark, H.originNote(p)]),
      el('p', { c: 'c-lead', k: 'lead', t: lead(p, w) }),
      next(p),
      el('div', { c: 'c-rows', k: 'rows' }, rowsOf(p).map((node) => describe(node, p, false))),
      el('a', { c: 'btn c-go' + (open ? ' pri' : ''), k: 'go', t: words, a: { href: H.hrefOf(p) + to } })]));
  }
  const small = (p, reason) => item(p, {}, el('article', { c: 'tile' + marks(p, reason) }, [
    el('h3', {}, [H.nameLink(p)]), agoNote(p), H.originNote(p),
    el('div', { c: 'c-grid', k: 'rows' }, rowsOf(p).map((node) => describe(node, p, true)))]));
  /** Cards in little room hold numbers alone: the heading of each group names their columns. */
  function columnKey() {
    const line = (lead, legend) => el('span', { c: 'keyline' }, [el('span', { c: 'kl', t: lead }), ...chips(legend)]);
    return el('span', { c: 'key', k: 'key', a: { 'aria-hidden': 'true' } }, [
      line('Ziffern von links:', COLUMNS[1][2]), line('Sicherheit:', withSupport(COLUMNS[4][2]))]);
  }
  const group = (key, text) => el('h2', { c: 'grp', k: 'h-' + key }, [el('span', { k: 'text', t: text }), state().anzeige === 'ziffern' ? columnKey() : null]);
  function firstView({ top, rest, reason }) {
    return [
      top.length ? group('top', 'Jetzt dran') : null,
      top.length ? el('ul', { c: 'tiles v-big n' + Math.min(top.length, 5), k: 'top', a: { 'aria-label': 'Jetzt dran' } }, top.map((p) => big(p, reason))) : null,
      rest.length ? group('rest', top.length ? 'Alle anderen' : 'Alle Projekte') : null,
      rest.length ? el('ul', { c: 'tiles v-small', k: 'rest', a: { 'aria-label': top.length ? 'Alle anderen' : 'Alle Projekte' } }, rest.map((p) => small(p, reason))) : null,
    ];
  }

  // ---------- the line above: view, filter, sorting ----------
  /** all is null while loading: the line stands already, only its numbers are missing. */
  function controls(all) {
    const v = state();
    const link = (key, value, kids, label) => el('a', { c: 'sg', k: value, a: { href: address(Object.assign({}, v, { [key]: value }), key), 'data-ov': key + '=' + value, 'aria-current': v[key] === value ? 'true' : null, 'aria-label': label || null } }, kids);
    const views = el('nav', { c: 'seg views', k: 'views', a: { 'aria-label': 'Ansicht' } },
      VIEWS.map(([value, words, drawing]) => link('ansicht', value, [icon(drawing), el('span', { c: 'steady', t: words, a: { 'data-words': words } })])));
    const displays = el('nav', { c: 'seg anzeige', k: 'anzeige', a: { 'aria-label': 'Zahlen als' } },
      DISPLAYS.map(([value, words, drawing]) => link('anzeige', value, [icon(drawing), el('span', { c: 'steady', t: words, a: { 'data-words': words } })])));
    const amount = (key) => (!all || (key === 'luecken' && !sec.known()) ? '–' : String(all.filter(MATCH[key]).length));
    const filters = el('nav', { c: 'seg filters', k: 'filters', a: { 'aria-label': 'Filter' } },
      FILTERS.map(([value, words, short]) => link('zeige', value, [el('span', { c: 'long', t: words }), el('span', { c: 'short', t: short }), el('b', { c: 'num', t: amount(value) })], words + ': ' + amount(value))));
    const current = SORTS.find((o) => o[0] === v.sortiert);
    const sort = el('div', { c: 'sortbox', k: 'sort' }, [
      el('button', { c: 'sortbtn', k: 'button', a: { type: 'button', 'aria-label': 'Sortiert nach: ' + current[1], 'aria-expanded': String(menuOpen), 'aria-controls': 'sortmenu' } }, [
        icon('sort'), el('span', { c: 'pre', t: 'Sortiert:' }),
        // the longest name keeps the width
        el('span', { c: 'val', a: { 'data-longest': SORTS[1][1] } }, [el('span', { c: 'long', t: current[1] }), el('span', { c: 'short', t: current[2] })]),
        icon('caret', 'caret')]),
      el('ul', { c: 'sortmenu', k: 'menu', a: { id: 'sortmenu', 'aria-label': 'Sortieren nach', hidden: menuOpen ? null : '' } },
        SORTS.map(([value, words]) => el('li', { k: value }, [el('a', { t: words, a: { href: address(Object.assign({}, v, { sortiert: value }), 'sortiert'), 'data-ov': 'sortiert=' + value, 'aria-current': v.sortiert === value ? 'true' : null } })]))),
    ]);
    return el('div', { c: 'controls', k: 'controls' }, [views, displays, filters, sort]);
  }

  const bodyClass = () => 'ovbody anz-' + state().anzeige + ' by-' + (state().sortiert === 'updates' ? 'sicherheit' : state().sortiert);

  function render(all, wait) {
    const reason = new Map();
    for (const w of wait) if (!reason.has(w.p.pfad)) reason.set(w.p.pfad, w);
    const data = arrange(all, reason);
    const v = state();
    let content;
    if (!data.top.length && !data.rest.length) {
      content = [el('div', { c: 'surface nomatch', k: 'nomatch' }, [
        el('p', { t: v.zeige === 'luecken' && !sec.known() ? 'Die Sicherheitsprüfung ist noch nicht gelesen.' : NOTHING[v.zeige] || 'Nichts zu zeigen.' }),
        el('a', { c: 'btn', t: 'Alle zeigen', a: { href: address(Object.assign({}, v, { zeige: 'alle' }), 'zeige'), 'data-ov': 'zeige=alle' } })])];
    } else content = v.ansicht === 'kacheln' ? [tilesView(data)] : v.ansicht === 'wichtig' ? firstView(data) : [rowsView(data)];
    return [controls(all), el('div', { c: bodyClass(), k: 'body-' + v.ansicht }, content)];
  }

  /** Placeholders in the shape of the remembered view. */
  function skeleton() {
    const v = state();
    const ph = (cls) => el('span', { c: 'ph ' + cls });
    // where the numbers will stand, in the shape of the chosen display
    const figures = v.anzeige === 'ziffern' ? () => [el('span', { c: 'phcards' }, [ph('nb'), ph('nb'), ph('nb')])]
      : v.anzeige === 'ring' ? () => [el('span', { c: 'phring' }, [ph('disc'), ph('line w50')])] : () => [ph('line w100'), ph('line w50')];
    const row = () => el('span', { c: 'zl' }, [ph('line w30'), ...figures()]);
    const four = () => [row(), row(), row(), row()];
    const name = () => el('span', { c: 'name' }, [ph('sign'), ph('line w50')]);
    const cards = (n, cls, inner) => el('ul', { c: 'tiles skel ' + cls, a: { 'aria-hidden': 'true' } }, Array.from({ length: n }, () => el('li', {}, [el('span', { c: 'tile' }, inner())])));
    let content;
    if (v.ansicht === 'kacheln') content = [cards(8, 'v-kacheln', () => [el('span', { c: 'bbrand' }, [ph('sign'), ph('line w70')]), el('span', { c: 'barea' }, four())])];
    else if (v.ansicht === 'wichtig') {
      content = [group('top', 'Jetzt dran'), cards(3, 'v-big n3', () => [name(), el('span', { c: 'c-rows' }, four())]),
        group('rest', 'Alle anderen'), cards(5, 'v-small', () => [name(), el('span', { c: 'c-grid' }, four())])];
    } else {
      content = [el('div', { c: 'table' }, [rowHead(), cards(8, 'v-zeilen', () => [el('span', { c: 'cell namecell' }, [name()]), ...four().map((r) => el('span', { c: 'cell' }, [r]))])])];
    }
    return [controls(null), el('div', { c: bodyClass(), k: 'skel' }, content)];
  }

  // ---------- acting on a choice ----------
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cards = () => [...H.main.querySelectorAll('.ovbody .tiles > li[data-k]')];
  /** A short calm movement from the old order to the new one; a new view fades in. */
  function choose(key, value) {
    const v = state();
    if (!PARTS[key] || v[key] === value || !PARTS[key].some((o) => o[0] === value)) return;
    const before = new Map(cards().map((li) => [li.dataset.k, li.getBoundingClientRect()]));
    keep(Object.assign({}, v, { [key]: value }), true);
    // another display keeps the order: nothing moves
    if (key !== 'anzeige') frozen = null;
    H.render();
    if (still()) return;
    const soft = { duration: 220, easing: 'ease-out' };
    if (key === 'ansicht' || key === 'anzeige') {
      const body = H.main.querySelector('.ovbody');
      if (body) body.animate([{ opacity: 0 }, { opacity: 1 }], soft);
      return;
    }
    for (const li of cards()) {
      const was = before.get(li.dataset.k);
      if (!was) { li.animate([{ opacity: 0 }, { opacity: 1 }], soft); continue; }
      const now = li.getBoundingClientRect(), x = was.left - now.left, y = was.top - now.top;
      if (x || y) li.animate([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }], soft);
    }
  }

  function setMenu(on, back) {
    menuOpen = on;
    const box = H.main.querySelector('.sortbox');
    if (!box) return;
    box.querySelector('.sortmenu').hidden = !on;
    box.querySelector('.sortbtn').setAttribute('aria-expanded', String(on));
    if (back) box.querySelector('.sortbtn').focus({ preventScroll: true });
  }
  const items = () => [...H.main.querySelectorAll('.sortmenu a')];
  const current = () => items().find((a) => a.hasAttribute('aria-current')) || items()[0];

  /** Returns true if the click was one of these controls. */
  function click(e) {
    const link = e.target.closest('a[data-ov]');
    if (link) {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return true;
      e.preventDefault();
      const [key, value] = link.dataset.ov.split('=');
      const inMenu = !!link.closest('.sortmenu'), inEmpty = !!link.closest('.nomatch');
      if (inMenu) setMenu(false, true);
      choose(key, value);
      // its button is gone, the filter takes over
      if (inEmpty) H.main.querySelector('.filters [data-k="alle"]').focus({ preventScroll: true });
      return true;
    }
    if (e.target.closest('.sortbtn')) {
      setMenu(!menuOpen);
      if (menuOpen) current().focus({ preventScroll: true });
      return true;
    }
    if (menuOpen && !e.target.closest('.sortbox')) setMenu(false);
    return false;
  }
  function keydown(e) {
    if (e.key === 'Escape' && menuOpen) { setMenu(false, true); return; }
    if (!e.target.closest || !e.target.closest('.sortbox')) return;
    if (e.key === ' ' && e.target.closest('.sortmenu a')) { e.preventDefault(); e.target.click(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (!menuOpen) { setMenu(true); current().focus(); return; }
    const all = items(), at = all.indexOf(doc.activeElement);
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : e.key === 'ArrowDown' ? (at + 1) % all.length : (at <= 0 ? all.length : at) - 1;
    all[to].focus();
  }
  function focusout(e) {
    if (menuOpen && e.target.closest('.sortbox') && e.relatedTarget && !e.relatedTarget.closest('.sortbox')) setMenu(false);
  }

  return { state, forget, render, skeleton, click, keydown, focusout };
};
