// The library beside a Mockup-Zentrale, in its frame. The page around it holds the scripts of a mockup, so the two only tell
// each other what says nothing about the projects: light or dark, drawer or not, where the keyboard goes, which filter was
// chosen. Nothing here may ever tell more, neither in a message nor by an answer that depends on the projects.
// Every message is { projuvo, was, … }; "projuvo" is "bibliothek" from here and "seite" from there.
(function () {
  'use strict';
  const doc = document, root = doc.documentElement, lib = doc.getElementById('lib');
  const given = JSON.parse(doc.getElementById('projuvo-stand').textContent), query = new URLSearchParams(location.search);
  const PICTURE_MS = 500;
  // no origin of its own. The page around it is either of the site, then location still names it, or the server has named it
  const AROUND = root.dataset.eltern || location.origin;
  const tell = (was, more) => { if (parent !== window) parent.postMessage(Object.assign({ projuvo: 'bibliothek', was }, more), AROUND); };

  const T = window.ProjuvoTeile(() => draw(), (url) => given.bilder[given.gleich[url] || url] || null);
  const list = T.list, NONE = { dringend: 0, luecke: 0, ende: 0, update: 0, hersteller: 0 };
  /** How the check of a project stands, without its findings. */
  function look(name) {
    if (!given.sicherheit) return { kind: '', z: NONE, stale: false };
    const s = Object.prototype.hasOwnProperty.call(given.sicherheit, name) ? given.sicherheit[name] : null, z = Object.assign({}, NONE, s && s.zahlen);
    const toDo = z.dringend + z.luecke + z.ende + z.update > 0;
    return { kind: T.verdict(s && { stand: s.stand, geprueft: s.geprueft, alt: s.alt, gaps: s.teils ? [1] : [] }, { found: toDo || z.hersteller > 0, toDo }), z: s && s.geprueft ? z : NONE, stale: false };
  }

  // ---------- ways out ----------
  // Behind a sign-in the session does not go along from here, because this page has no origin: a page that needs none leads on.
  const way = (href) => (given.tor ? '/anmelden/weiter.html#' : '') + href;
  const el = (tag, p, kids) => T.el(tag, p && p.a && p.a.href ? Object.assign({}, p, { a: Object.assign({}, p.a, { href: way(p.a.href) }) }) : p, kids);
  const toolLink = (name, label, href, current) => { const a = T.toolLink(name, label, href, current); a.setAttribute('href', way(href)); return a; };
  function libHead(o) {
    const head = T.libHead(Object.assign({ words: given.woerter }, o));
    for (const a of head.querySelectorAll('a[href]')) a.setAttribute('href', way(a.getAttribute('href')));
    return head;
  }
  // the next page takes over filter and place, see rahmen.js; in another tab nothing of that is wanted
  doc.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const was = link.getAttribute('href');
    if (/^\/[^/]+\/mockups(\/|$)/.test(was.replace('/anmelden/weiter.html#', ''))) return; // never to a page of mockups
    link.setAttribute('href', was + frame.handOver());
    setTimeout(() => link.setAttribute('href', was));
  });

  const bars = T.scrollbars(doc.body, () => [...lib.querySelectorAll('.scroll')]);
  const frame = window.ProjuvoRahmen({ el, icon: T.icon, str: T.str, list, count: T.count, children: T.children, hrefOf: T.hrefOf, byName: T.byName, mini: T.mini, stateSign: T.stateSign, look, paint: T.paintColours,
    lib, main: el('div'), waits: T.waitsOf, tool: T.toolButton, toolLink, libHead, coloured: T.coloured, place: () => bars.place(),
    memory: { filter: query.get('f') || '', y: 0, own: true, keep: (filter) => tell('filter', { filter }) } });
  const projects = given.projekte ? list(given.projekte) : null;
  const own = list(projects).find((p) => p.pfad === query.get('p') || T.safeDecode(p.pfad) === query.get('p')) || null;
  function draw() {
    frame.paint({ view: 'mockups', slug: own ? '' : undefined, p: own, projects, failed: !projects,
      // signing out needs a request, so here the way leads to the account
      account: query.get('k') === '1' ? el('div', { c: 'acct', k: 'acct' }, [el('a', { c: 'acctl', a: { href: '/_seite/konto.html' } }, [T.icon('user'), T.el('span', { t: 'Konto' })])]) : null });
    bars.place();
  }

  // ---------- what the two sides tell each other ----------
  const slim = () => root.classList.contains('schmal');
  const stops = () => [...lib.querySelectorAll('a[href], button, input')].filter((x) => x.getClientRects().length);
  addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== parent || e.origin !== AROUND || !d || d.projuvo !== 'seite') return;
    if (d.was === 'bild') {
      root.dataset.m = d.m === 'dark' ? 'dark' : 'light';
      root.classList.toggle('schmal', d.schmal === true);
      draw();
    } else if (d.was === 'fokus') {
      // opened by hand: the ring of the keyboard waits for the first key
      root.classList.toggle('still', d.still === true);
      const all = stops(), to = d.wo === 'letztes' ? all[all.length - 1] : all[0];
      if (to) to.focus({ preventScroll: true });
    }
  });
  lib.addEventListener('click', (e) => { if (!frame.click(e) && e.target.closest('[data-act="theme"]')) tell('hell-dunkel'); });
  addEventListener('keydown', () => root.classList.remove('still'), true);
  lib.addEventListener('keydown', (e) => {
    if (!slim() || e.defaultPrevented) return;
    if (e.key === 'Escape') tell('zu');
    else if (e.key === 'Tab' && !e.shiftKey && doc.activeElement === stops().pop()) { e.preventDefault(); tell('vorn'); }
  });

  draw();
  // painted once with its font and its pictures, then it may be seen
  const until = Date.now() + PICTURE_MS;
  const ready = () => { if (T.picturesSettled(list(projects)) || Date.now() > until) { draw(); tell('fertig'); } else setTimeout(ready, 10); };
  doc.fonts.ready.then(ready);
})();
