// The frame around every page: the library of all projects at the left with its search, its filter and the tools below
// it. On a narrow screen it becomes a slim bar with a drawer. What it shows of a project is the same everywhere: its
// name, when it was last worked on, and what there is to do. Everything goes into the page as text only. Beside a
// Mockup-Zentrale it is a page of its own in a frame (bibliothek.js).
window.ProjuvoRahmen = function (H) {
  'use strict';
  const { el, icon, str, count, children, hrefOf, byName, mini, stateSign, waits } = H;
  const A = window.projuvoArbeit;
  const doc = document, root = doc.documentElement;
  const FILTERS = [['', 'Alle'], ['aktiv', 'Aktiv'], ['wartet', 'Wartet']];

  // ---------- filter and place in the list, for the next page of this visit ----------
  // The mockups of every project can read what the browser keeps for this site. So the filter alone stays there. The place in
  // the list tells how many projects there are at least: it is handed over to the next page, which takes it at once, and never
  // to a page of mockups. In the history of this page it may stay, nobody else reads that.
  const KEEP = 'projuvo-bibliothek', PLACE = 'projuvo-platz', HANDED = /^#bib=(aktiv|wartet|)\.(\d{1,6})$/;
  const session = {
    get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch (e) { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or refused */ } },
    drop(key) { try { sessionStorage.removeItem(key); } catch (e) { /* storage refused */ } },
  };
  const scrolled = () => (list() ? Math.round(list().scrollTop) : 0);
  function visit() {
    const kept = session.get(KEEP) || {}, handed = session.get(PLACE), here = history.state && history.state.lib;
    session.drop(PLACE);
    // from the library beside the mockups both come with the address
    const sent = HANDED.exec(location.hash);
    if (sent) { try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* too many calls */ } }
    const filter = sent ? sent[1] : kept.filter, keep = (f) => session.set(KEEP, { filter: f });
    keep(typeof filter === 'string' ? filter : '');
    const note = () => { try { history.replaceState(Object.assign({}, history.state, { lib: scrolled() }), ''); } catch (e) { /* too many calls */ } };
    let timer = 0;
    H.lib.addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(note, 200); }, { capture: true, passive: true });
    // what is written during pagehide does not always reach the history entry
    for (const end of ['beforeunload', 'pagehide']) addEventListener(end, note);
    doc.addEventListener('click', (e) => {
      const link = e.target.closest && e.target.closest('a[href]');
      // a link that only changes this page, or opens another tab, hands nothing over
      if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || link.target || link.dataset.push) return;
      const to = new URL(link.href);
      if (to.origin === location.origin && !/^\/[^/]+\/mockups(\/|$)/.test(to.pathname)) { session.set(PLACE, scrolled()); return; }
      session.drop(PLACE);
      // on the PC the mockups have another address, which learns the filter from the web server (adressen.js)
      if (to.origin === location.origin && /^projekte(\.localhost)?$/.test(location.hostname)) doc.cookie = 'projuvo-filter=' + (S.filter || 'alle') + '; path=/; max-age=10; SameSite=Strict';
    });
    return { filter, y: sent ? Number(sent[2]) : typeof here === 'number' ? here : typeof handed === 'number' ? handed : 0, keep };
  }
  const list = () => H.lib.querySelector('.groups');
  // memory: what stands in for all this where the library is a page of its own
  const memory = H.memory || visit();
  const S = { filter: FILTERS.some(([f]) => f === memory.filter) ? memory.filter : '', text: '', open: false, order: null, last: null };

  // ---------- what there is, per project: most important first ----------
  const LOOKS = {
    loading: ['', 'wird gelesen'], never: ['never', 'noch nie geprüft'], failed: ['warn', 'Prüfung gescheitert'], gone: ['warn', 'Prüfer nicht erreichbar'],
    unread: ['warn', 'Prüfung nicht lesbar'], old: ['warn', 'Prüfung veraltet'], part: ['', 'nichts gefunden, teils ungeprüft'], none: ['', 'nichts zu prüfen'], good: ['', 'alles aktuell'], wait: ['', 'nichts zu tun'],
  };
  /**
   * { s: state, n: number, t: word }, without the zeros. What waits for the vendor is nothing to do and is left out. A
   * check that never ran, failed or is old is said as well: without it the rest would look complete.
   */
  function facts(p) {
    const look = H.look(p.ordner), z = look.z, open = waits(p), out = [];
    if (z.dringend) out.push({ s: 'dringend', n: z.dringend, t: 'dringend' });
    if (z.luecke) out.push({ s: 'luecke', n: z.luecke, t: z.luecke === 1 ? 'Lücke' : 'Lücken' });
    if (open) out.push({ s: 'offen', n: open, t: 'wartet', bare: true });
    if (z.update) out.push({ s: 'update', n: z.update, t: z.update === 1 ? 'Update' : 'Updates' });
    if (z.ende) out.push({ s: 'ende', n: z.ende, t: z.ende === 1 ? 'läuft aus' : 'laufen aus' });
    const [sign, text] = LOOKS[look.kind] || ['', ''];
    if (sign) out.push({ s: sign, n: 0, t: text });
    return out.length ? out : [{ s: '', n: 0, t: text }];
  }
  const inWords = (x) => (x.n && !x.bare ? x.n + ' ' : '') + x.t;

  function row(p, at) {
    const all = facts(p), idle = A.idle(p), day = A.shortDay(idle), name = str(p.ordner);
    const words = all.map(inWords).join(', ');
    const link = el('a', { c: 'book', a: { href: hrefOf(p), 'aria-current': at.slug !== undefined && at.p === p ? 'page' : null, title: name + ': ' + words } }, [
      mini(p), el('span', { c: 'bt' }, [el('b', { t: name }), day ? el('small', { t: day }) : null]),
      el('span', { c: 'bf2' }, all.map((x) => el('span', { c: 'bi' + (x.s ? '' : ' quiet'), a: { 'data-st': x.s || null } }, [
        x.s ? stateSign(x.s) : null, x.n ? el('span', { c: 'bn' + (x.bare ? ' bare' : ''), t: String(x.n) }) : null, el('span', { c: 'bw', t: x.t })])))]);
    H.paint(link, p);
    // the colour of the line beside the open project comes with its logo, and nothing stands in for it
    if (!H.coloured(p)) link.style.setProperty('--c1', 'transparent');
    return el('li', { k: str(p.pfad) }, [link]);
  }

  // ---------- order, search and filter ----------
  /** The order is taken once per page load, so that a refresh in the background moves nothing; what is new joins at the end. */
  function groups(projects) {
    if (!S.order) {
      const sorted = [...projects].sort((a, b) => A.more(a, b) || byName(a, b));
      S.order = { on: sorted.filter(A.active).map((p) => p.pfad), off: sorted.filter((p) => !A.active(p)).map((p) => p.pfad) };
    }
    const known = new Set([...S.order.on, ...S.order.off]);
    for (const p of projects) if (!known.has(p.pfad)) S.order.off.push(p.pfad);
    const by = new Map(projects.map((p) => [p.pfad, p])), pick = (ids) => ids.map((id) => by.get(id)).filter(Boolean);
    return [pick(S.order.on), pick(S.order.off)];
  }
  const holes = (p) => { const z = H.look(p.ordner).z; return z.dringend + z.luecke; };
  const matches = (p, f) => (f === 'aktiv' ? A.active(p) : f === 'wartet' ? waits(p) > 0 || holes(p) > 0 : true);
  const plain = (s) => str(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const fits = (p) => matches(p, S.filter) && plain(p.ordner).includes(plain(S.text.trim()));

  // ---------- painting ----------
  const product = 'Projuvo';
  const placeLink = (href, name, drawing, current) => el('a', { c: 'homeRow', k: href, a: { href, 'aria-current': current ? 'page' : null } }, [icon(drawing), el('span', { t: name })]);
  function body(at) {
    const projects = at.projects || S.last;
    const head = (shown) => el('div', { c: 'finder', k: 'finder' }, [
      el('label', { c: 'find', k: 'find' }, [icon('search'), el('input', { a: { id: 'suche', type: 'search', 'aria-label': 'Projekt suchen', placeholder: 'Projekt suchen', autocomplete: 'off', spellcheck: 'false' } })]),
      el('div', { c: 'seg', k: 'seg', a: { role: 'group', 'aria-label': 'Projekte filtern' } }, FILTERS.map(([f, t]) => el('button', { c: 'sg', k: 'f' + f, a: { type: 'button', 'data-lib': f, 'aria-pressed': String(f === S.filter) } },
        [el('span', { t }), el('i', { t: shown ? String(shown.filter((p) => matches(p, f)).length) : '–' })])))]);
    if (!projects) {
      return [head(null), el('div', { c: 'groups', k: 'groups' }, [el('p', { c: 'none', k: 'none', t: at.failed ? 'Die Projekte konnten nicht gelesen werden.' : '' })])];
    }
    const [on, off] = groups(projects).map((ps) => ps.filter(fits));
    const group = (key, title, ps) => (ps.length ? el('section', { c: 'group', k: key, a: { 'aria-label': title } }, [el('h2', { k: 'h', t: title }), el('ul', { k: 'l' }, ps.map((p) => row(p, at)))]) : null);
    const none = !projects.length ? 'Noch kein Projekt.' : S.text.trim() || S.filter !== 'wartet' ? 'Kein Projekt passt dazu.' : 'Gerade wartet nichts auf dich.';
    return [head(projects), el('div', { c: 'groups scroll', k: 'groups', a: { tabindex: '-1' } }, [
      group('on', 'Gerade dran', on), group('off', 'Ruht gerade', off), on.length || off.length ? null : el('p', { c: 'none', k: 'none', t: none })])];
  }

  /** at: { view, slug, p, projects, failed, account }. */
  let now = null, placed = false;
  function paint(at) {
    now = at;
    const dark = root.dataset.m === 'dark';
    children(H.lib, el('div', {}, [
      H.libHead({ open: S.open }),
      el('div', { c: 'drawer', k: 'drawer', a: { id: 'drawer' } }, [
        el('nav', { c: 'places', k: 'places', a: { 'aria-label': 'Seiten' } }, [placeLink('/', 'Übersicht', 'home', at.view === 'overview'), placeLink('/sicherheit/', 'Sicherheit', 'sicherheit', at.view === 'allsec')]),
        ...body(at),
        el('div', { c: 'tools', k: 'tools' }, [
          H.tool(dark ? 'sun' : 'moon', dark ? 'Helle Ansicht' : 'Dunkle Ansicht', 'theme'),
          H.toolLink('gear', 'Einstellungen', '/einstellungen/', at.view === 'settings'),
          H.toolLink('info', 'Über ' + product, '/_seite/ueber.html', at.view === 'ueber'),
          at.account || null])])]));
    fit();
    if (!placed && (at.projects || S.last)) {
      placed = true;
      if (memory.y) list().scrollTop = memory.y;
      seat();
    }
  }
  /** Where no place is handed over, the row of the open project comes into view, until somebody moves the list. */
  let moved = !memory.own;
  for (const hand of moved ? [] : ['wheel', 'pointerdown', 'keydown']) H.lib.addEventListener(hand, () => { moved = true; }, { passive: true });
  function seat() {
    const box = list(), own = !moved && H.lib.querySelector('.book[aria-current]');
    // a frame is 150 px high until the page around it has its styles
    if (!own || innerHeight <= 150) return;
    const from = own.offsetTop - box.offsetTop, room = box.clientHeight - own.offsetHeight, to = from > room ? from - room : 0;
    if (box.scrollTop !== to) box.scrollTop = to;
  }
  const again = () => { if (now) paint(now); };

  /** Words that do not fit side by side give way to sign and number; they stay for screen readers and in the title. */
  function fit() {
    const rows = [...H.lib.querySelectorAll('.bf2')];
    for (const r of rows) r.classList.remove('tight');
    const long = rows.filter((r) => r.clientWidth && r.scrollWidth > r.clientWidth);
    for (const r of long) r.classList.add('tight');
  }

  // ---------- the drawer of a narrow screen ----------
  const slim = () => matchMedia('(max-width: 899px)').matches;
  function drawer(open) {
    if (S.open === open) return;
    S.open = open;
    root.classList.toggle('drawer-open', open);
    H.lib.classList.toggle('open', open);
    H.main.inert = open;
    again();
    if (open) { const box = H.lib.querySelector('.homeRow'); if (box) box.focus({ preventScroll: true }); } else H.lib.querySelector('.menu').focus({ preventScroll: true });
  }

  H.lib.addEventListener('input', (e) => { if (e.target.id === 'suche') { S.text = e.target.value; again(); list().scrollTop = 0; H.place(); } });
  H.lib.addEventListener('keydown', (e) => {
    if (e.target.id !== 'suche') return;
    if (e.key === 'Enter') { const hit = H.lib.querySelector('.book'); if (hit && S.text.trim()) hit.click(); }
    if (e.key === 'Escape' && S.text) { e.target.value = S.text = ''; again(); e.stopPropagation(); e.preventDefault(); }
  });
  /** True if the click was for the library. */
  function click(e) {
    const f = e.target.closest('[data-lib]');
    if (f) { S.filter = f.dataset.lib; memory.keep(S.filter); list().scrollTop = 0; again(); H.place(); return true; }
    if (e.target.closest('[data-act="drawer"]')) { drawer(!S.open); return true; }
    if (S.open && (e.target === H.lib || !e.target.closest('.lib'))) { drawer(false); return true; }
    return false;
  }
  function keydown(e) {
    if (!S.open) return;
    if (e.key === 'Escape') { drawer(false); return; }
    if (e.key !== 'Tab') return;
    const all = [...H.lib.querySelectorAll('a[href], button, input')].filter((x) => x.getClientRects().length), at = all.indexOf(H.lib.getRootNode().activeElement);
    if (at === (e.shiftKey ? 0 : all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
  }
  const settle = () => { if (S.open && !slim()) drawer(false); fit(); seat(); };
  addEventListener('resize', settle);

  return {
    paint, again, groups, click, keydown, fit, settle, close: () => drawer(false),
    /** What the server knew last of the projects: it comes with the page and is shown until the answer of now is there. */
    recall() { try { S.last = JSON.parse(doc.getElementById('projuvo-stand').textContent).projekte; } catch (e) { S.last = null; } return S.last; },
    remember() { S.last = null; },
    forget() { session.drop(KEEP); session.drop(PLACE); },
    /** Filter and place as the end of an address, for the page a link of this library leads to. */
    handOver: () => '#bib=' + S.filter + '.' + scrolled(),
  };
};
