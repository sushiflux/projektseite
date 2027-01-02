// Puts the frame of Projuvo around a Mockup-Zentrale while it is served: the library at the left, the stage of the project
// with its tabs, one theme for the whole site, its words, and the mockups as its cards. Where a design needs the whole
// window (the variants of a question, one variant large) there is no stage and the library becomes a slim bar.
// The web server adds this file to the page together with what is known about this one project, because the page itself may
// not ask for anything. The files of the Zentrale are not changed and it looks as before when opened from disk. The stage is
// that of the other pages (buehne.js). It and the slim bar stand in shadow trees, since the Zentrale has classes of the same names.
// Every script of a mockup can read this page. So nothing about another project may ever come into it: the library is a frame
// with a page of its own, which nobody here can look into (bibliothek.js says what the two tell each other).
(function () {
  'use strict';
  if (window.projektseiteHaus) return;
  window.projektseiteHaus = true;
  // inside a frame, or as a view within a question, the Zentrale around it already has the frame
  if (window.top !== window.self || new URLSearchParams(location.search).get('zentrale') === '1') return;
  const at = /^\/([^/]+)\/mockups(\/|$)/.exec(location.pathname);
  if (!at) return;

  const doc = document, root = doc.documentElement, app = doc.getElementById('app');
  // the folder of the project, named by the web server in the line that loads this file
  const folder = (doc.currentScript && doc.currentScript.getAttribute('data-projekt')) || '';
  const data = window.ZENTRALE_DATA || {};

  // ---------- nothing shows before all of it is there, but never longer than a moment ----------
  const WAIT_MS = 1500, PICTURE_MS = 500;
  root.classList.add('ps-wait');
  const hide = doc.createElement('style');
  hide.textContent = 'html.ps-wait body{visibility:hidden}';
  const fit = () => { window.dispatchEvent(new Event('resize')); }; // the Zentrale evens its tiles on resize
  const show = () => {
    if (!root.classList.contains('ps-wait')) return;
    root.classList.remove('ps-wait', 'ps-dark');
    fit();
    if (doc.fonts) doc.fonts.ready.then(fit);
  };
  setTimeout(show, WAIT_MS);

  const own = (name) => '/_seite/' + name;
  const sheet = (name, into, media) => {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = own(name);
    if (media) link.media = media;
    link.ready = new Promise((done) => { link.onload = link.onerror = done; });
    into.append(link);
    return link;
  };
  /** In the order given; one that is there already is not fetched again. */
  const scripts = (names) => Promise.all(names.map((name) => new Promise((done, fail) => {
    const s = doc.createElement('script');
    s.async = false;
    s.src = own(name);
    s.onload = done;
    s.onerror = () => fail(new Error(name));
    doc.head.append(s);
  })));
  doc.head.append(hide);
  const look = sheet('zentrale.css', doc.head);

  // ---------- one theme for the whole site: the cookie of Projuvo ----------
  const shown = () => (root.dataset.m === 'dark' ? 'dark' : 'light');
  const chosen = () => (/(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(doc.cookie) || [])[1];
  const write = (mode) => { doc.cookie = 'clr-mode=' + mode + '; path=/; max-age=31536000; SameSite=Strict'; };
  // where the mockups have an address of their own (heim.js), the site is another one: links lead there, and it hears of a switch
  const heim = window.projuvoHeim, site = heim ? heim.haupt : '';
  const remember = () => { const before = chosen(), now = shown(); write(now); if (heim && before && before !== now) heim.sagen(now); };
  /** The switch of the Zentrale also remembers it there and draws anew. */
  function turn(want) {
    if (want === shown()) return;
    const button = doc.querySelector('#app > header.top > .mode') || doc.querySelector('#app > header.top .seg button[data-m="' + want + '"]');
    if (!button) { root.dataset.m = want; return; }
    button.click();
  }
  function follow() {
    // an address that asks for a mode wins for this visit
    if (new URLSearchParams(location.search).get('m')) return;
    const want = chosen();
    if (!want) { remember(); return; }
    if (want === shown()) return;
    turn(want);
    if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
  }
  const ask = () => { follow(); if (heim) heim.fragen((mode) => { if (mode !== chosen()) { write(mode); follow(); } }); };
  ask();
  window.addEventListener('pageshow', (e) => { if (e.persisted) ask(); else follow(); });
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') ask(); });

  // ---------- small helpers ----------
  function node(tag, cls, attributes, kids) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    for (const name of Object.keys(attributes || {})) e.setAttribute(name, attributes[name]);
    e.append(...(kids || []).filter(Boolean));
    return e;
  }

  // ---------- which page of the Zentrale this is ----------
  // start and mockup stand beside the library below the stage and scroll like every page; the others fill the window
  const LARGE = ['p-frage', 'p-gross', 'p-ansicht'];
  const LEVEL = { 'p-dash': 0, 'p-mockup': 1, 'p-frage': 2, 'p-gross': 3, 'p-ansicht': 3 };
  const NARROW = '(max-width: 899px)';
  const pageOf = () => [...app.classList].find((c) => c in LEVEL) || '';
  const large = () => LARGE.includes(pageOf());

  // ---------- library and stage ----------
  /** A shadow tree of its own, in which the styles of the site hold and those of the Zentrale do not. */
  function booth(id, sheets) {
    const host = node('div', '', { id, 'data-m': shown() }), tree = host.attachShadow({ mode: 'open' });
    return { host, tree, links: sheets.map(([name, media]) => sheet(name, tree, media)) };
  }
  const beside = booth('ps-lib', [['style.css'], ['haus.css'], ['schmal.css', NARROW]]), above = booth('ps-stage', [['style.css'], ['buehne.css']]);
  const slimSheet = beside.links[2];
  const slim = () => large() || matchMedia(NARROW).matches;
  let draw = () => {}, open = false;

  // ---------- the library: a frame that is asked for at once ----------
  const FILTER = 'projuvo-bibliothek', FILTERS = ['', 'aktiv', 'wartet'];
  let filter = '', signedIn = false;
  try { signedIn = localStorage.getItem('projektseite-konto') === '1'; } catch (e) { /* storage refused */ }
  const keepFilter = (f) => { filter = f; try { sessionStorage.setItem(FILTER, JSON.stringify({ filter: f })); } catch (e) { /* storage refused */ } if (heim) heim.filter = f; };
  try { filter = JSON.parse(sessionStorage.getItem(FILTER)).filter; } catch (e) { /* nothing kept or storage refused */ }
  // the page before has said which one it was
  if (heim) keepFilter(heim.filter !== null ? heim.filter : FILTERS.includes(filter) ? filter : '');
  const lib = node('header', 'lib', { id: 'lib', 'aria-label': 'Projekte' }), bar = node('div', 'libbar');
  const library = node('iframe', 'drawer', { id: 'drawer', title: 'Projekte', src: site + '/_bibliothek/?' + new URLSearchParams({ p: at[1], m: shown(), s: slim() ? '1' : '', k: signedIn ? '1' : '', f: FILTERS.includes(filter) ? filter : '' }) });
  lib.append(bar, library);
  beside.tree.append(lib);
  // the frame has no origin of its own that could be named here; nothing secret is ever said to it
  const tell = (was, more) => { if (library.contentWindow) library.contentWindow.postMessage(Object.assign({ projuvo: 'seite', was }, more), '*'); };
  let told = '';
  function picture(again) {
    const now = shown() + slim();
    if (now === told && !again) return;
    told = now;
    tell('bild', { m: shown(), schmal: slim() });
  }
  let painted = null;
  const ready = new Promise((done) => { painted = done; });
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== library.contentWindow || e.origin !== 'null' || !d || d.projuvo !== 'bibliothek') return;
    if (d.was === 'fertig') { picture(true); painted(); }
    else if (d.was === 'hell-dunkel') turn(shown() === 'dark' ? 'light' : 'dark');
    else if (d.was === 'zu') drawer(false);
    else if (d.was === 'vorn' && open) bar.querySelector('.menu').focus({ preventScroll: true });
    else if (d.was === 'filter' && FILTERS.includes(d.filter)) keepFilter(d.filter);
  });
  /** The keyboard goes into the library: to its first or its last stop. */
  const enter = (wo, still) => { library.focus({ preventScroll: true }); tell('fokus', { wo, still: !!still }); };
  /** byHand: with the mouse or a finger, not with the keyboard. */
  function drawer(want, byHand) {
    if (open === want) return;
    open = want;
    root.classList.toggle('drawer-open', open);
    lib.classList.toggle('open', open);
    app.inert = open;
    draw();
    if (open) enter('erstes', byHand); else if (bar.querySelector('.menu')) bar.querySelector('.menu').focus({ preventScroll: true });
  }
  lib.addEventListener('click', (e) => { if (e.target.closest('[data-act="drawer"]')) drawer(!open, e.detail > 0); else if (open && e.target === lib) drawer(false); });
  // arrows and Escape in the bar are not meant for the Zentrale
  lib.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (!open) return;
    if (e.key === 'Escape') drawer(false);
    // from the last stop the way leads into the library by itself
    else if (e.key === 'Tab' && e.shiftKey && e.target.closest('.menu')) { e.preventDefault(); enter('letztes'); }
  });
  window.addEventListener('resize', () => { if (open && !slim()) drawer(false); picture(); });

  function build() {
    let given = null;
    try { given = JSON.parse(doc.getElementById('projuvo-projekt').textContent); } catch (e) { /* the page came without it */ }
    const T = window.ProjuvoTeile(() => draw()), { el, str, children } = T, hrefOf = (x) => site + T.hrefOf(x), holder = el('div');
    above.tree.append(holder);
    app.prepend(above.host);
    const stage = window.ProjuvoBuehne({ el, icon: T.icon, str, count: T.count, hrefOf, byName: T.byName, mini: T.mini, stateSign: T.stateSign, mockupNumbers: T.mockupNumbers, picture: T.picture, sign: T.sign, paint: T.paintColours, look: () => null, nextStep: () => null, atPc: () => false });
    const name = folder || str(data.config && data.config.name) || T.safeDecode(at[1]).charAt(0).toUpperCase() + T.safeDecode(at[1]).slice(1);
    const p = { ordner: name, pfad: at[1], marke: (given && given.marke) || null };

    // how much of the slim bar the path of the Zentrale leaves free
    let project = null;
    const room = new ResizeObserver(() => { if (project) root.style.setProperty('--ps-lead', Math.ceil(project.getBoundingClientRect().right) + 'px'); });

    draw = () => {
      const parts = T.look(p), back = 'Zurück zu ' + name;
      // without the stage the bar says which project this is
      children(bar, el('div', {}, [T.libHead({ open, place: large() ? el('a', { c: 'lplace', k: 'place', a: { href: hrefOf(p), 'aria-label': back, title: back } }, [...T.emblem(p, parts, false), ...T.naming(parts, name)]) : null })]));
      if (site) for (const a of bar.querySelectorAll('a[href="/"]')) a.setAttribute('href', site + '/');
      children(holder, el('div', {}, [stage.lowStage(p, 'mockups')]));
      const now = bar.querySelector('.lplace');
      if (now !== project) { project = now; room.disconnect(); if (now) room.observe(now); }
    };
    above.tree.addEventListener('click', (e) => {
      const tab = e.target.closest('.tab[aria-current]');
      if (!tab || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      // the start of the Zentrale, without loading the page again
      e.preventDefault();
      if (pageOf() === 'p-dash' && /^#?\/?$/.test(location.hash)) scrollTo(0, 0); else location.hash = '#/';
    });
    draw();
    const drawn = new Promise((done) => {
      const until = Date.now() + PICTURE_MS;
      (function ask() { if (T.picturesSettled([p]) || Date.now() > until) done(); else setTimeout(ask, 20); })();
    });
    return Promise.all([...beside.links, ...above.links].map((l) => l.ready).concat(drawn)).then(() => draw());
  }

  // ---------- the words of the site ----------
  const BUILD = 'Im Bau', WORK = 'In Arbeit';
  /** Headings read "In Arbeit"; a state beside a number or on a mockup is written small, as in the rest of the site. */
  function rename(el, small) {
    for (const text of el.childNodes) {
      if (text.nodeType !== 3) continue;
      let value = text.nodeValue.split(BUILD).join(WORK);
      if (small) value = value.replace(/^(Alle|Offen|In Arbeit|Fertig)\b/, (word) => word.charAt(0).toLowerCase() + word.slice(1));
      if (value !== text.nodeValue) text.nodeValue = value;
    }
  }
  function words() {
    // the start of the Zentrale is the page "Mockups", in the path and for a reader of the page
    for (const el of doc.querySelectorAll('#app .path li:first-child a, #app .db > h1')) {
      for (const text of el.childNodes) if (text.nodeType === 3 && text.nodeValue === 'Übersicht') text.nodeValue = 'Mockups';
    }
    for (const el of doc.querySelectorAll('#app .path a, #app .path .now')) rename(el);
    for (const el of doc.querySelectorAll('#app .seg a, #app .grp h2, #app .st > span')) rename(el, true);
    for (const el of doc.querySelectorAll('#app .seg a[aria-label*="' + BUILD + '"], #app .grp[aria-label="' + BUILD + '"]')) el.setAttribute('aria-label', el.getAttribute('aria-label').split(BUILD).join(WORK));
  }

  // ---------- the mockups as cards ----------
  // Only the tiles of a current Zentrale are dressed; an older one with its own list stays as it is. Nothing of the
  // Zentrale is taken away: its parts stand in another order, and the style sheet hides what is said elsewhere.
  const STATES = { offen: 'offen', bau: 'arbeit', fertig: 'fertig' };
  const topics = Array.isArray(data.topics) ? data.topics : [];
  const sign = (state) => node('i', 'ps-sign', { 'data-st': state, 'aria-hidden': 'true' });
  const day = (t) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String((t && (t.chosenDate || t.date)) || '')); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; };
  function card(tile) {
    const inner = tile.querySelector(':scope > a .tc'), title = inner && inner.querySelector('.th');
    if (!title) return;
    const topic = topics.find((t) => t && t.topic === tile.dataset.topic);
    const [line, said, steps, foot] = ['.tn', '.tx', '.pbar', '.tf'].map((s) => inner.querySelector(':scope > ' + s));
    const number = line && line.querySelector('b'), area = line && line.querySelector('span'), state = foot && foot.querySelector('.st > span');
    // what differs from plain "fertig", such as "verworfen" or "ersetzt", is said as well
    const more = state && /,\s*(.+)/.exec(state.textContent);
    const text = String((topic && (topic.about || topic.note)) || '').trim();
    const meta = node('span', 'ps-meta', null, [area, day(topic) ? node('span', '', null, [day(topic)]) : null, more ? node('span', 'ps-more', null, [more[1]]) : null]);
    const about = text && !(said && said.textContent.includes(text)) ? node('span', 'ps-about', null, [text]) : null;
    inner.prepend(node('span', 'ps-num', null, [number || '']), node('span', 'ps-main', null, [title, meta, steps, foot]), node('span', 'ps-say', null, [about, said]));
    if (line) line.remove();
    if (number) number.replaceChildren(node('span', 'ps-sr', null, ['Mockup ']), number.textContent.replace(/^Mockup\s+/, ''));
    tile.classList.add('ps-card');
  }
  function cards() {
    let added = false;
    for (const tile of doc.querySelectorAll('#app .tiles > .tile[data-topic]:not(.ps-card)')) { card(tile); added = true; }
    for (const el of doc.querySelectorAll('#app .seg .sg')) { const n = el.querySelector('b'); el.classList.toggle('ps-null', !!n && n.textContent.trim() === '0'); }
    for (const [key, state] of Object.entries(STATES)) {
      for (const el of doc.querySelectorAll('#app .seg .f-' + key + ', #app .grp.g-' + key + ' > .lh > h2, #app .b-' + key)) if (!el.querySelector(':scope > .ps-sign')) el.prepend(sign(state));
    }
    // nothing open and nothing in progress, and no search or filter in the way: say so as the rest of the site does
    const calm = doc.querySelector('#app .db > .calm');
    if (calm && !calm.querySelector('.ps-alldone') && doc.querySelector('#app .grp.g-fertig') && !doc.querySelector('#app .grp.g-offen, #app .grp.g-bau')
      && /^#?\/?$/.test(location.hash)) calm.prepend(node('b', 'ps-alldone', null, ['Alles fertig']));
    if (added) requestAnimationFrame(fit);
  }

  // ---------- the page scrolls as a whole, the Zentrale only knows its own inner scroller ----------
  // the places stand in the history of this page, beside what the Zentrale keeps there
  let spots = (history.state && history.state.spots) || {}, here = null, box = null, settled = false;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // before the page has its look it is shorter, and a place cut off by that is none to remember
  const keep = () => { if (settled && here && here.page && !LARGE.includes(here.page)) spots[here.hash] = scrollY; };
  window.addEventListener('scroll', keep, { passive: true });
  // what is written during pagehide does not always reach the history entry
  for (const end of ['beforeunload', 'pagehide']) window.addEventListener(end, () => { try { history.replaceState(Object.assign({}, history.state, { spots }), ''); } catch (e) { /* too many calls */ } });
  /** After every step: the way up and a redraw of the same page come back to their place, everything else starts on top. */
  function settle() {
    const now = { page: pageOf(), hash: location.hash }, scroller = app.querySelector('.full > .scr');
    const moved = !here || now.page !== here.page || now.hash !== here.hash;
    if (!moved && scroller === box) return;
    const up = !here || (!moved) || LEVEL[now.page] < LEVEL[here.page];
    const typing = here && !moved ? false : doc.activeElement && doc.activeElement.id === 'mz-search';
    here = now;
    box = scroller;
    if (moved) {
      drawer(false);
      slimSheet.media = large() ? 'all' : NARROW;
      picture();
      draw();
    }
    if (root.classList.contains('ps-large') !== large()) {
      root.classList.toggle('ps-large', large());
      // the Zentrale has measured the room of the other form
      fit();
    }
    if (!large() && !typing) scrollTo(0, up ? spots[now.hash] || 0 : 0);
  }

  // ---------- the title of the start page ----------
  const title = node('span', 'ps-title', { 'aria-hidden': 'true' }, ['Mockups']);
  function place() {
    const bar = doc.querySelector('#app > header.top');
    if (bar && bar.firstChild !== title) bar.prepend(title);
  }

  function dress() {
    place();
    words();
    cards();
    settle();
  }
  new MutationObserver(dress).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  dress();
  doc.body.prepend(beside.host);
  new MutationObserver(() => { remember(); for (const b of [beside, above]) b.host.dataset.m = shown(); picture(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-m'] });

  const framed = scripts(['marke.js', 'farben.js', 'teile.js', 'buehne.js']).then(build)
    // without the stage the mockups are still there to look at
    .catch((e) => { console.error(e); });
  Promise.all([look.ready, framed, ready]).then(() => { settle(); show(); if (!large()) scrollTo(0, spots[location.hash] || 0); settled = true; });
})();
