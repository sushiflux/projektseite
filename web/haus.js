// Puts the frame of Projuvo around a Mockup-Zentrale while it is served: the library at the left, the stage of the project
// with its tabs, one theme for the whole site, its words, and the mockups as its cards. Where a design needs the whole
// window (the variants of a question, one variant large) there is no stage and the library becomes a slim bar.
// The web server adds this file to the page together with what the library shows, because the page itself may not ask for
// anything. The files of the Zentrale are not changed and it looks as before when opened from disk. Library and stage are
// those of the other pages (rahmen.js, buehne.js); they stand in shadow trees, since the Zentrale has classes of the same names.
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
  const remember = () => { doc.cookie = 'clr-mode=' + shown() + '; path=/; max-age=31536000; SameSite=Strict'; };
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
  follow();
  window.addEventListener('pageshow', follow);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') follow(); });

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
  let frame = null, draw = () => {}, slimSheet = null;
  /** A shadow tree of its own, in which the styles of the site hold and those of the Zentrale do not. */
  function booth(id, sheets) {
    const host = node('div', '', { id, 'data-m': shown() }), tree = host.attachShadow({ mode: 'open' });
    return { host, tree, links: sheets.map(([name, media]) => sheet(name, tree, media)) };
  }
  function build() {
    let given = null;
    try { given = JSON.parse(doc.getElementById('projuvo-stand').textContent); } catch (e) { /* the page came without it */ }
    const T = window.ProjuvoTeile(() => draw()), { el, str, list, children } = T;
    const beside = booth('ps-lib', [['style.css'], ['schmal.css', NARROW]]), above = booth('ps-stage', [['style.css'], ['buehne.css']]);
    const lib = el('header', { c: 'lib', a: { id: 'lib', 'aria-label': 'Projekte' } }), holder = el('div');
    slimSheet = beside.links[1];
    beside.tree.append(lib);
    above.tree.append(holder);
    doc.body.prepend(beside.host);
    app.prepend(above.host);
    new MutationObserver(() => { remember(); for (const b of [beside, above]) b.host.dataset.m = shown(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-m'] });

    const NONE = { dringend: 0, luecke: 0, ende: 0, update: 0, hersteller: 0 };
    const results = (given && given.sicherheit) || null;
    /** How the check of a project stands, without its findings. */
    function check(name) {
      if (!results) return { kind: '', z: NONE, stale: false };
      const s = Object.prototype.hasOwnProperty.call(results, name) ? results[name] : null, z = Object.assign({}, NONE, s && s.zahlen);
      const toDo = z.dringend + z.luecke + z.ende + z.update > 0;
      return { kind: T.verdict(s && { stand: s.stand, geprueft: s.geprueft, alt: s.alt, gaps: s.teils ? [1] : [] }, { found: toDo || z.hersteller > 0, toDo }), z: s && s.geprueft ? z : NONE, stale: false };
    }
    const bars = T.scrollbars(beside.tree, () => [...lib.querySelectorAll('.scroll')]);
    const shared = { el, icon: T.icon, str, list, count: T.count, children, hrefOf: T.hrefOf, byName: T.byName, mini: T.mini, stateSign: T.stateSign, look: check, paint: T.paintColours };
    frame = window.ProjuvoRahmen(Object.assign({ lib, main: app, waits: T.waitsOf, tool: T.toolButton, toolLink: T.toolLink, place: () => bars.place(), slim: () => large() || matchMedia(NARROW).matches }, shared));
    const stage = window.ProjuvoBuehne(Object.assign({ picture: T.picture, sign: T.sign, nextStep: () => null, mockupNumbers: T.mockupNumbers, atPc: () => false }, shared));

    const projects = given ? list(given.projekte) : frame.recall();
    let slug = at[1];
    try { slug = decodeURIComponent(slug); } catch (e) { /* keep it as it is */ }
    const name = folder || str(data.config && data.config.name) || slug.charAt(0).toUpperCase() + slug.slice(1);
    if (projects) frame.remember(projects);
    const p = list(projects).find((x) => x.ordner === name) || { ordner: name, pfad: at[1], mockups: null, liste: null, marke: null };
    let signedIn = false;
    try { signedIn = localStorage.getItem('projektseite-konto') === '1'; } catch (e) { /* storage refused */ }

    // how much of the slim bar the path of the Zentrale leaves free
    let project = null;
    const room = new ResizeObserver(() => { if (project) root.style.setProperty('--ps-lead', Math.ceil(project.getBoundingClientRect().right) + 'px'); });

    draw = () => {
      const parts = T.look(p), back = 'Zurück zu ' + name;
      frame.paint({ view: 'mockups', slug: at[1], p, projects, failed: !projects,
        // signing out needs a request, so here the way leads to the account
        account: signedIn ? el('div', { c: 'acct', k: 'acct' }, [el('a', { c: 'acctl', a: { href: '/_seite/konto.html' } }, [T.icon('user'), el('span', { t: 'Konto' })])]) : null,
        // without the stage the bar says which project this is
        place: large() ? el('a', { c: 'lplace', k: 'place', a: { href: T.hrefOf(p), 'aria-label': back, title: back } }, [...T.emblem(p, parts, false), ...T.naming(parts, name)]) : null });
      children(holder, el('div', {}, [stage.lowStage(p, 'mockups')]));
      bars.place();
      const now = lib.querySelector('.lplace');
      if (now !== project) { project = now; room.disconnect(); if (now) room.observe(now); }
    };

    beside.tree.addEventListener('click', (e) => {
      if (!frame.click(e) && e.target.closest('[data-act="theme"]')) turn(shown() === 'dark' ? 'light' : 'dark');
    });
    // arrows and Escape in the library are not meant for the Zentrale
    beside.tree.addEventListener('keydown', (e) => { frame.keydown(e); e.stopPropagation(); });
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
  const KEEP = 'projuvo-mockups-' + at[1];
  let spots = {}, here = null, box = null, settled = false;
  try { spots = JSON.parse(sessionStorage.getItem(KEEP)) || {}; } catch (e) { /* nothing kept or storage refused */ }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // before the page has its look it is shorter, and a place cut off by that is none to remember
  const keep = () => { if (settled && here && here.page && !LARGE.includes(here.page)) spots[here.hash] = scrollY; };
  window.addEventListener('scroll', keep, { passive: true });
  window.addEventListener('pagehide', () => { try { sessionStorage.setItem(KEEP, JSON.stringify(spots)); } catch (e) { /* storage refused */ } });
  /** After every step: the way up and a redraw of the same page come back to their place, everything else starts on top. */
  function settle() {
    const now = { page: pageOf(), hash: location.hash }, scroller = app.querySelector('.full > .scr');
    const moved = !here || now.page !== here.page || now.hash !== here.hash;
    if (!moved && scroller === box) return;
    const up = !here || (!moved) || LEVEL[now.page] < LEVEL[here.page];
    const typing = here && !moved ? false : doc.activeElement && doc.activeElement.id === 'mz-search';
    here = now;
    box = scroller;
    if (moved && frame) {
      frame.close();
      slimSheet.media = large() ? 'all' : NARROW;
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

  const framed = scripts(['marke.js', 'farben.js', 'arbeit.js', 'teile.js', 'rahmen.js', 'buehne.js']).then(build)
    // without the frame the mockups are still there to look at
    .catch((e) => { console.error(e); });
  Promise.all([look.ready, framed]).then(() => { settle(); if (frame) { slimSheet.media = large() ? 'all' : NARROW; draw(); } show(); if (!large()) scrollTo(0, spots[location.hash] || 0); settled = true; });
})();
