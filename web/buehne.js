// The stage of a project in the colours of its logo, the tabs on its lower edge, the line of what waits, and the shelves
// with their covers and the diary of the last two weeks. Everything goes into the page as text only.
window.ProjuvoBuehne = function (H) {
  'use strict';
  const { el, icon, str, count, hrefOf, byName, mini, stateSign, mockupNumbers } = H;
  const A = window.projuvoArbeit;
  const LABEL = { sicherheit: 'Sicherheit', mockups: 'Mockups', changelog: 'Changelog', roadmap: 'Roadmap' };
  const AREAS = Object.keys(LABEL);

  // ---------- the one thing worth saying about an area ----------
  const WORDS = { dringend: () => 'dringend', luecke: (n) => (n === 1 ? 'Lücke' : 'Lücken'), ende: (n) => (n === 1 ? 'läuft aus' : 'laufen aus'), update: (n) => (n === 1 ? 'Update' : 'Updates'), hersteller: () => 'beim Hersteller',
    offen: () => 'offen', arbeit: () => 'in Arbeit', fertig: () => 'fertig' };
  const SAYS = { loading: ['', 'wird gelesen'], never: ['never', 'nie geprüft'], failed: ['warn', 'gescheitert'], gone: ['warn', 'kein Prüfer'], unread: ['warn', 'nicht lesbar'], old: ['warn', 'veraltet'],
    part: ['', 'nichts gefunden'], none: ['', 'nichts zu prüfen'], good: ['fertig', 'nichts gefunden'], wait: ['', 'nichts zu tun'] };
  const first = (z, order) => { const s = order.find((k) => z[k] > 0); return s ? { n: z[s], t: WORDS[s](z[s]), s } : null; };
  /** { n: number or 0, t: words, s: state, none: there is no page for it }. */
  function gist(kind, p) {
    if (kind === 'sicherheit') {
      const look = H.look(p.ordner), [s, t] = SAYS[look.kind] || ['', ''], known = first(look.z, ['dringend', 'luecke', 'ende', 'update', 'hersteller']);
      // a failed check never reads as fine; what it still knows to be urgent comes first
      return known && (!look.stale || known.s === 'dringend') ? known : { n: 0, t, s, none: look.kind === 'none' };
    }
    if (kind === 'changelog') {
      if (p.liste) return { n: 0, t: H.atPc(p) ? 'am PC bestätigen' : 'Liste prüfen', s: 'offen', none: H.atPc(p) && !p.changelog };
      const n = p.changelog ? Number(p.changelog.versionen) || 0 : 0;
      return n ? { n, t: n === 1 ? 'Version' : 'Versionen', s: '' } : { n: 0, t: p.changelog ? 'noch leer' : 'keiner', s: '', none: !p.changelog };
    }
    if (kind === 'mockups') {
      if (!p.mockups) return { n: 0, t: 'keine', s: '', none: true };
      const z = mockupNumbers(p);
      if (!z) return { n: 0, t: 'ohne Zahlen', s: '' };
      if (z.building === null) return z.open ? { n: z.open, t: 'offen', s: 'offen' } : { n: z.all, t: 'gesamt', s: '' };
      return first({ offen: z.open, arbeit: z.building, fertig: z.done }, ['offen', 'arbeit', 'fertig']) || { n: 0, t: 'noch leer', s: '' };
    }
    if (!p.roadmap) return { n: 0, t: 'keine', s: '', none: true };
    const z = p.roadmap.zahlen;
    return z ? first(z, ['arbeit', 'offen', 'fertig']) || { n: 0, t: 'noch leer', s: '' } : { n: 0, t: 'ohne Zahlen', s: '' };
  }
  const spoken = (g) => (g.n ? g.n + ' ' : '') + g.t;

  // ---------- the stage ----------
  /** The name of a project in large: its wordmark for dark ground, else the folder name. */
  function title(p) {
    const word = H.picture(p, 'wortmarke');
    return word ? el('img', { c: 'word', k: 'word', a: { src: word, alt: str(p.ordner) } }) : el('span', { c: 'word asText' + (/[^\s-]{12}/.test(str(p.ordner)) ? ' longword' : ''), k: 'name', t: str(p.ordner) });
  }
  function figure(p, cls) {
    const logo = H.picture(p, 'logo');
    if (logo) return el('img', { c: cls, k: cls, a: { src: logo, alt: '' } });
    const sign = H.sign(p);
    sign.setAttribute('class', cls + ' sign');
    sign.setAttribute('data-k', cls + ' sign');
    return sign;
  }
  function stage(p, size, kids, heading) {
    const node = el('section', { c: 'stage ' + size, k: 'stage ' + p.pfad, a: { 'aria-label': str(p.ordner) } }, [
      el('div', { c: 'wall', k: 'wall', a: { 'aria-hidden': 'true' } }), el('div', { c: 'floor', k: 'floor', a: { 'aria-hidden': 'true' } }),
      el('div', { c: 'figure', k: 'figure', a: { 'aria-hidden': 'true' } }, [figure(p, 'real'), figure(p, 'mirror')]),
      el('div', { c: 'say', k: 'say' }, [el(heading || 'h1', { c: 'title', k: 'title' }, size === 'low' ? [el('a', { a: { href: hrefOf(p), 'aria-label': 'Zurück zu ' + str(p.ordner) } }, [title(p)])] : [title(p)]), ...(kids[0] || [])]),
      kids[1] || null]);
    H.paint(node, p);
    return node;
  }
  const button = (cls, href, text, arrow) => el('a', { c: 'btn ' + cls, k: cls, a: { href } }, [el('span', { t: text }), arrow ? icon('go') : null]);
  /** "Als Nächstes": the step in progress or the next open one, with what is done in it where the roadmap says so. */
  function next(p, brief) {
    const n = H.nextStep(p);
    if (!n) return null;
    return el('div', { c: 'next', k: 'next' }, [el('p', { c: 'nlead', k: 'l', t: 'Als Nächstes' }), el('p', { c: 'step', k: 's', t: n.title }), brief && n.brief ? el('p', { c: 'brief', k: 'b', t: n.brief }) : null]);
  }
  const roadHref = (p) => { const n = H.nextStep(p); return hrefOf(p) + 'roadmap/' + (n && n.nummer ? '#punkt-' + encodeURIComponent(n.nummer) : ''); };
  /** When it was worked on, in one line. */
  function since(p) {
    const w = A.work(p), idle = A.idle(p);
    if (idle === null) return 'Noch ohne Arbeit in den letzten zwei Wochen';
    const last = 'Zuletzt ' + A.dayWords(idle);
    return w.known && w.ages.length ? last + ', an ' + count(w.ages.length, 'Tag', 'Tagen') + ' in zwei Wochen' : last;
  }
  function bigStage(p) {
    const facts = el('nav', { c: 'facts', k: 'facts', a: { 'aria-label': 'Bereiche von ' + str(p.ordner) } }, AREAS.map((kind) => {
      const g = gist(kind, p);
      return el(g.none ? 'span' : 'a', { c: 'fact', k: kind, a: { href: g.none ? null : hrefOf(p) + kind + '/' } }, [icon(kind),
        el('span', {}, [el('span', { c: 'fk', t: LABEL[kind] }), el('span', { c: 'fv', a: { 'data-st': g.s || null } }, [g.s ? stateSign(g.s) : null, el('span', { t: spoken(g) })])])]);
    }));
    return stage(p, 'big', [[el('p', { c: 'since', k: 'since', t: since(p) }), next(p, true),
      el('div', { c: 'sacts', k: 'acts' }, [button('strong', hrefOf(p), 'Weiterarbeiten', true), p.roadmap ? button('ghostly', hrefOf(p) + 'roadmap/', 'Zur Roadmap') : null])], facts], 'h2');
  }
  function tabs(p, view) {
    const tab = (key, name, href, drawing) => el('a', { c: 'tab', k: 't' + key, a: { href, 'aria-current': view === (key || 'project') ? 'page' : null } }, [icon(drawing), el('span', { t: name })]);
    return el('nav', { c: 'tabs', k: 'tabs', a: { 'aria-label': 'Bereiche von ' + str(p.ordner) } }, [tab('', 'Übersicht', hrefOf(p), 'home'), ...AREAS.map((kind) => tab(kind, LABEL[kind], hrefOf(p) + kind + '/', kind))]);
  }
  const midStage = (p) => stage(p, 'mid', [[next(p, false), p.roadmap ? el('div', { c: 'sacts', k: 'acts' }, [button('strong', roadHref(p), 'Weiterarbeiten', true)]) : null], tabs(p, 'project')]);
  const lowStage = (p, view) => stage(p, 'low', [null, tabs(p, view === 'security' ? 'sicherheit' : view)], 'p');

  // ---------- what waits: one line of a fixed height, three entries, the rest behind "weitere" ----------
  const SHOWN = 3;
  function waitLine(all, check, popOpen) {
    const inside = (x) => [mini(x.p), el('span', { c: 'what' }, [el('b', { t: str(x.p.ordner) }), el('span', { c: 'tw', a: { 'data-st': x.s } }, [stateSign(x.s), el('span', { t: x.what })])])];
    // what is done on the PC is said, not offered as a button
    const entry = (x, cls) => (x.atPc ? el('span', { c: 'todo atpc' + cls, k: x.kind + ' ' + str(x.p.pfad), a: { title: x.label } }, inside(x))
      : el('a', { c: 'todo' + cls, k: x.kind + ' ' + str(x.p.pfad), a: { href: hrefOf(x.p) + x.kind + '/', 'aria-label': x.label, title: x.label, 'data-kind': x.kind } }, [...inside(x), icon('go', 'arrow')]));
    const more = all.length > 1 ? el('div', { c: 'morebox' + (all.length > SHOWN ? '' : ' few'), k: 'morebox' }, [
      el('button', { c: 'btn more', k: 'more', a: { type: 'button', 'data-act': 'more', 'aria-expanded': String(popOpen), 'aria-controls': 'pop' } }, [
        all.length > SHOWN ? el('span', { c: 'wide', t: '+' + (all.length - SHOWN) + ' weitere' }) : null, el('span', { c: 'slim', t: '+' + (all.length - 1) + ' weitere' })]),
      el('div', { c: 'pop', k: 'pop', a: { id: 'pop', hidden: popOpen ? null : '' } }, [el('ul', {}, all.map((x) => el('li', { k: x.kind + ' ' + str(x.p.pfad) }, [entry(x, '')])))])]) : null;
    return el('section', { c: 'waitline' + (all.length ? ' on' : '') + (all.length > SHOWN ? ' many' : ''), k: 'waits', a: { 'aria-label': 'Wartet auf dich' } }, [
      el('h2', { k: 'h', t: 'Wartet auf dich' }),
      el('div', { c: 'todos', k: 'todos' }, all.length ? all.slice(0, SHOWN).map((x, i) => entry(x, i ? ' later' : '')) : [el('p', { k: 'calm', t: 'Gerade nichts. Du hast freie Bahn.' })]),
      more, check]);
  }

  // ---------- shelves ----------
  function cover(p) {
    const cells = AREAS.map((kind) => {
      const g = gist(kind, p), number = g.n ? String(g.n) : g.s ? '' : '–';
      return el('span', { c: 'cell2', k: kind, a: { 'data-st': g.s || null } }, [icon(kind), el('span', { c: 'cn', a: { 'aria-hidden': 'true' } }, [g.s ? stateSign(g.s) : null, number ? el('span', { t: number }) : null]), el('span', { c: 'sr', t: LABEL[kind] + ': ' + spoken(g) })]);
    });
    const node = el('a', { c: 'cover', a: { href: hrefOf(p) } }, [
      el('span', { c: 'art', k: 'art' }, [el('span', { c: 'ghost', k: 'ghost', a: { 'aria-hidden': 'true' } }, [figure(p, 'veiled')]), figure(p, 'sig'), title(p)]),
      el('span', { c: 'foot2', k: 'foot' }, cells)]);
    H.paint(node, p);
    return node;
  }
  function days(p, cls) {
    const on = new Set(A.work(p).ages);
    const node = el('span', { c: 'days' + (cls || ''), k: 'days', a: { 'aria-hidden': 'true' } }, Array.from({ length: A.WINDOW }, (x, i) => el('i', { c: on.has(A.WINDOW - 1 - i) ? 'on' : '' })));
    H.paint(node, p);
    return node;
  }
  const axis = () => el('p', { c: 'axis', k: 'axis', a: { 'aria-hidden': 'true' } }, [el('span', { t: 'vor 2 Wochen' }), el('span', { t: 'heute' })]);
  /** Rows without a day of work say nothing when there are many: then only those with work are shown. */
  const DIARY = 10;
  function diary(projects) {
    const worked = projects.filter((p) => A.work(p).ages.length), shown = projects.length > DIARY && worked.length ? worked : projects;
    return el('section', { c: 'diary', k: 'diary' }, [el('h2', { k: 'h', t: 'Deine letzten 14 Tage' }),
      el('ul', { k: 'l' }, shown.slice(0, 2 * DIARY).map((p) => el('li', { k: str(p.pfad) }, [el('a', { a: { href: hrefOf(p), title: str(p.ordner) } }, [mini(p), el('span', { c: 'sr', t: str(p.ordner) + ': ' + count(A.work(p).ages.length, 'Arbeitstag', 'Arbeitstage') }), days(p)])]))), axis()]);
  }
  const shelf = (key, name, ps) => (ps.length ? el('section', { c: 'shelf ' + key, k: key, a: { 'aria-label': name } }, [el('h2', { k: 'h', t: name }), el('ul', { c: 'covers', k: 'row' }, ps.map((p) => el('li', { k: str(p.pfad) }, [cover(p)])))]) : null);
  function shelves(on, off) {
    return el('div', { c: 'shelves' + (off.length ? '' : ' full'), k: 'shelves' }, [shelf('first', 'Zuletzt daran gearbeitet', on), shelf('second', 'Ruht gerade', off), diary([...on, ...off])]);
  }
  const ph = (cls) => el('span', { c: 'ph ' + cls });
  /** The same shapes without content. */
  const bareStage = (size) => el('div', { c: 'stage ' + size + ' skel', k: 'stageskel', a: { 'aria-hidden': 'true' } }, [el('div', { c: 'wall' }), el('div', { c: 'floor' })]);
  const bareWaits = () => el('div', { c: 'waitline skel', k: 'waitskel', a: { 'aria-hidden': 'true' } });
  const bareShelves = () => el('div', { c: 'shelves skel', k: 'shelfskel', a: { 'aria-hidden': 'true' } }, [el('div', { c: 'shelf first' }, [el('h2', {}, [ph('line w30')]), el('div', { c: 'covers' }, Array.from({ length: 5 }, () => el('span', { c: 'cover' })))])]);

  /** The work of one project on its own page. */
  const workCard = (p) => el('section', { c: 'area card2 workcard', k: 'work' }, [el('h2', { k: 'h', t: 'Arbeitstage' }), el('p', { c: 'calm2', k: 'c', t: since(p) }), days(p, ' large'), axis()]);

  return { bigStage, midStage, lowStage, waitLine, shelves, workCard, bareStage, bareWaits, bareShelves, byWork: (projects) => [...projects].sort((a, b) => A.more(a, b) || byName(a, b)) };
};
