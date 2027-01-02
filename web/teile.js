// What every page of Projuvo is built with: signs, the element builder, the quiet update of what stands on the screen, logos
// and wordmarks, slim scrollbars, and how a result of the check reads. Used by app.js and, beside a Mockup-Zentrale, by
// haus.js and bibliothek.js. "painted" is called when pictures have arrived. given(address): only where a page may load
// nothing, the picture of an address that came with it, or null. Everything from a project goes into the page as text only.
window.ProjuvoTeile = function (painted, given) {
  'use strict';
  const doc = document, root = doc.documentElement;

  // ---------- icons (line icons after Tabler), fixed strings only ----------
  const svg = (d) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">' + d + '</svg>';
  const ICONS = {
    chev: svg('<path d="M9 6l6 6-6 6"/>'),
    left: svg('<path d="M19 12H6M11 6.5L5.5 12l5.5 5.5"/>'),
    go: svg('<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11.5v4.5"/><path d="M12 8h.01" stroke-width="2.4"/>'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1 1M17.4 17.4l1 1M18.4 5.6l-1 1M6.6 17.4l-1 1"/>'),
    moon: svg('<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'),
    folder: svg('<path d="M5 5h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>'),
    warn: svg('<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><path d="M12 17h.01" stroke-width="2.6"/>'),
    x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    urgent: svg('<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M12 7.5v5.5"/><path d="M12 16.500h.01" stroke-width="2.8"/>'),
    home: svg('<path d="M3 11.5L12 4l9 7.500"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>'),
    rows: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    tiles: svg('<rect x="3" y="5" width="8" height="14" rx="1"/><rect x="13" y="5" width="8" height="14" rx="1"/>'),
    first: svg('<rect x="3" y="4" width="18" height="9" rx="1"/><path d="M3 17h4v3H3zM10 17h4v3h-4zM17 17h4v3h-4z"/>'),
    bars: svg('<path d="M3 7h5M12 7h9M3 12h11M18 12h3M3 17h3M10 17h11"/>'),
    digits: svg('<path d="M3.500 9.500L6 8v8M9.500 9.500a2.200 2.200 0 0 1 4.200.8c0 2-4.200 3.200-4.200 5.700h4.500M16.500 8H21l-2.800 3.300c4 0 3.500 4.700.6 4.700-1.100 0-2-.5-2.500-1.200"/>'),
    ring: svg('<path d="M12 4a8 8 0 1 1-7.500 5.200"/><path d="M5.800 6.700A8 8 0 0 1 9 4.600"/>'),
    check: svg('<path d="M5 12.500l4.500 4.500L19 7"/>'),
    sort: svg('<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.500L17 4l3.5 3.500"/>'),
    caret: svg('<path d="M6 9l6 6 6-6"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M5 20.500c0-4 3-6.500 7-6.500s7 2.500 7 6.500"/>'),
    out: svg('<path d="M13.500 8V4.500H5v15h8.500V16"/><path d="M10 12h11M17.500 8.500L21 12l-3.500 3.500"/>'),
    gear: svg('<path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.5 1.1c1.6-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1.1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1.1 2.5c.9 1.6-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.5 1.1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1.1c-1.6.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1.1-2.5c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.6.8-3.3 2.4-2.4 1 .6 2.3.1 2.5-1.1z" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3"/>'),
    up: svg('<path d="M12 19V5M6.5 10.500L12 5l5.5 5.500"/>'),
    down: svg('<path d="M12 5v14M6.5 13.500L12 19l5.5-5.500"/>'),
    done: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.500l2.800 2.800L16.500 9.500"/>'),
    shelf: svg('<path d="M4 4h4v16H4zM10 4h4v16h-4zM16.500 4.500l3.500-.800 3 15.600-3.500.700z"/>'),
    search: svg('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'),
    // the states and the kinds of findings, drawn so that they can be told apart without their colour
    offen: svg('<circle cx="12" cy="12" r="8"/>'),
    arbeit: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
    fertig: svg('<path d="M5 12.500l5 5L19.500 7"/>'),
    dringend: svg('<path d="M12 4l9 16H3z" fill="currentColor"/>'),
    luecke: svg('<path d="M12 4l9 16H3z"/>'),
    update: svg('<path d="M12 20V5M5.500 11.500L12 5l6.500 6.500"/>'),
    ende: svg('<path d="M7 3h10M7 21h10M8 3v3.500c0 2 4 3.500 4 5.500s-4 3.500-4 5.500V21M16 3v3.500c0 2-4 3.500-4 5.500s4 3.500 4 5.500V21"/>'),
    hersteller: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4.500l3 1.500"/>'),
    never: svg('<circle cx="12" cy="12" r="8" stroke-dasharray="3.200 3.100"/>'),
    // the four areas of a project
    sicherheit: svg('<path d="M12 3l7.500 2.800v5.700c0 4.500-3.100 7.700-7.500 9.500-4.400-1.800-7.500-5-7.500-9.500V5.800z"/><path d="M8.800 12l2.300 2.300 4.200-4.300"/>'),
    mockups: svg('<rect x="3" y="4.500" width="18" height="15" rx="1.500"/><path d="M3 9h18M9.500 9v10.500"/>'),
    changelog: svg('<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M9 11h7M9 14.500h7M9 18h4"/>'),
    roadmap: svg('<path d="M5.500 21V4"/><path d="M5.500 4.500h13l-3 4.250 3 4.250h-13"/>'),
  };

  /**
   * Element builder. p: c class, t text, a attributes, k stable key (kept across refreshes).
   */
  function el(tag, p, kids) {
    const e = doc.createElement(tag);
    p = p || {};
    if (p.c) e.className = p.c;
    if (p.t !== undefined) e.textContent = p.t;
    if (p.k !== undefined) e.setAttribute('data-k', p.k);
    if (p.a) for (const [name, value] of Object.entries(p.a)) if (value !== null && value !== undefined && value !== false) e.setAttribute(name, value);
    for (const kid of kids || []) if (kid || kid === 0) e.append(kid);
    return e;
  }
  /** Only for the fixed drawings of this file, never for text from a project. */
  function fixed(markup) {
    const holder = doc.createElement('template');
    holder.innerHTML = markup;
    return holder.content.firstChild;
  }
  function icon(name, cls) {
    const node = fixed(ICONS[name]);
    if (cls) node.setAttribute('class', cls);
    return node;
  }
  /** The small sign of a state; its colour comes from the element around it or from its own state. */
  const stateSign = (state) => el('span', { c: 'zs', a: { 'data-st': state, 'aria-hidden': 'true' } }, [icon(state)]);

  // ---------- small helpers ----------
  const str = (v) => (v === null || v === undefined ? '' : String(v));
  const list = (v) => (Array.isArray(v) ? v : []);
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const pad2 = (n) => String(n).padStart(2, '0');
  const clock = (d) => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const hrefOf = (p) => '/' + str(p.pfad) + '/';
  const safeDecode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const byName = (a, b) => str(a.ordner).localeCompare(str(b.ordner), 'de', { sensitivity: 'base' });

  // ---------- sign of a project ----------
  const marken = window.projuvoMarke;
  const sign = (p) => fixed(marken.sign(str(p.ordner)));

  // ---------- logo and wordmark from a project's own files ----------
  const THEMES = ['hell', 'dunkel'];
  // a moment for the pictures, so that a page is painted once; after that sign and name stand in
  const PICTURE_WAIT_MS = 800;
  const pictures = new Map();
  let pictureCount = 0, pictureLate = false, pictureTimer = 0, soonTimer = 0;
  /** Many pictures arrive within one moment: they are painted together. */
  const soon = () => { if (!soonTimer) soonTimer = setTimeout(() => { soonTimer = 0; painted(); }, 16); };

  /** The loading state of one of a project's pictures, or null where it has none. Only its own two addresses count. */
  function entry(p, kind, theme) {
    const set = p.marke && p.marke[kind], own = set && set[theme];
    if (own !== '/' + str(p.pfad) + '/_marke/' + kind + '-' + theme) return null;
    const url = given ? given(own) : own;
    if (!url) return null;
    let it = pictures.get(url);
    if (it) return it;
    const img = new Image();
    it = { url, state: 'wait', box: null, img };
    pictures.set(url, it);
    const done = () => { it.state = it.box ? 'ok' : 'failed'; pictureCount++; soon(); };
    img.onload = () => { it.box = marken.ink(img); if (kind === 'logo') farben.learn(url, img); done(); };
    img.onerror = done;
    img.src = url;
    return it;
  }
  function picturesSettled(projects) {
    const open = projects.flatMap((p) => ['logo', 'wortmarke'].flatMap((kind) => THEMES.map((t) => entry(p, kind, t)))).filter((it) => it && it.state === 'wait');
    if (!open.length || pictureLate) return true;
    if (!pictureTimer) pictureTimer = setTimeout(() => { pictureLate = true; pictureCount++; painted(); }, PICTURE_WAIT_MS);
    return false;
  }
  /** What can be shown on a light and on a dark ground. */
  const look = (p) => THEMES.map((theme) => {
    const [logo, word] = ['logo', 'wortmarke'].map((kind) => entry(p, kind, theme));
    return { logo: logo && logo.state === 'ok' ? logo : null, word: word && word.state === 'ok' ? word : null };
  });
  const branded = (parts) => parts.some((x) => x.logo || x.word);
  /** One element where light and dark show the same, else one for each. */
  const themed = (values, make) => (values[0] === values[1] ? [values[0] ? make(values[0], '', '') : null]
    : values.map((v, i) => (v ? make(v, ' only-' + THEMES[i], THEMES[i]) : null)));

  /** A picture in a slot of fixed size, measured in units of the sign height --s. */
  function art(it, kind, cls, theme) {
    const slot = el('span', { c: 'brand ' + kind + cls, k: kind + theme }, [el('img', { a: { src: it.url, alt: '' } })]);
    const set = marken.place(it.box, kind);
    for (const name of Object.keys(set)) slot.style.setProperty(name, set[name].toFixed(4));
    return slot;
  }
  /** Before a name: the logo; nothing where only a wordmark stands (`words`); else the computed sign. */
  function emblem(p, parts, words) {
    return [
      ...themed(parts.map((x) => x.logo), (it, cls, theme) => art(it, 'logo', cls, theme)),
      ...themed(parts.map((x) => !x.logo && !(words && x.word)), (yes, cls, theme) => {
        const node = sign(p);
        if (cls) node.classList.add(cls.trim());
        node.setAttribute('data-k', 'sign' + theme);
        return node;
      }),
    ];
  }
  /** The name of a project: its wordmark, or the folder name as text. */
  const naming = (parts, text) => [
    ...themed(parts.map((x) => x.word), (it, cls, theme) => art(it, 'word', cls, theme)),
    ...themed(parts.map((x) => !x.word), (yes, cls, theme) => el('span', { c: 'nm' + cls, k: 'nm' + theme, t: text })),
  ];

  // ---------- a project on dark ground: stage and covers ----------
  const farben = window.projuvoFarben;
  /** The address of its picture for dark ground. A logo may stand there in its light variant, a wordmark may not. */
  const darkEntry = (p, kind) => {
    const own = entry(p, kind, 'dunkel');
    return kind === 'logo' && (!own || own.state === 'failed') ? entry(p, kind, 'hell') : own;
  };
  const picture = (p, kind) => { const it = darkEntry(p, kind); return it && it.state === 'ok' ? it.url : ''; };
  /** Gives an element the two colours of a project and the clear air below its logo. */
  function paintColours(node, p) {
    const it = darkEntry(p, 'logo'), c = farben.of(it && it.state !== 'failed' ? it.url : '');
    node.style.setProperty('--c1', c.c1);
    node.style.setProperty('--c2', c.c2);
    node.style.setProperty('--air', String(c.air));
  }
  /** Are the colours of a project known, or is its logo still on its way? */
  const coloured = (p) => { const it = darkEntry(p, 'logo'); return !it || it.state !== 'wait'; };
  /** The logo or the computed sign in one small size. Its room stays empty until the logo is there. */
  function mini(p) {
    const own = THEMES.map((theme) => entry(p, 'logo', theme));
    if (own.some((it) => it && it.state === 'wait')) return el('span', { c: 'mini', k: 'mini' });
    return el('span', { c: 'mini', k: 'mini', a: { 'aria-hidden': 'true' } }, emblem(p, own.map((it) => ({ logo: it && it.state === 'ok' ? it : null })), false));
  }

  // ---------- what waits and what was found ----------
  function mockupNumbers(p) {
    const z = p.mockups && p.mockups.zahlen;
    if (!z) return null;
    // older data files of the Mockup-Zentrale do not know what is in progress: then both are null
    const sorted = z.bau !== null && z.bau !== undefined && z.fertig !== null && z.fertig !== undefined;
    return { all: Number(z.alle) || 0, open: Number(z.offen) || 0, building: sorted ? Number(z.bau) || 0 : null, done: sorted ? Number(z.fertig) || 0 : null };
  }
  /** How much of a project waits for a decision: open mockups and an open list. */
  const waitsOf = (p) => { const z = mockupNumbers(p); return (z ? z.open : 0) + (p.liste ? 1 : 0); };
  /**
   * How a result of the check reads. none: nothing to check, never, failed, gone: the checker is away, old, found: something
   * to do, wait: all that is left waits for the vendor, part: nothing found, but not everything could be checked, good. Only
   * "good" may say that all is well. e: { stand, geprueft, alt, gaps }; unread: the last look at the result failed.
   */
  function verdict(e, { found, toDo, gone, unread }) {
    const fine = !!e && (e.stand === 'ok' || e.stand === 'nichts');
    if (e && e.stand === 'nichts' && !found) return 'none';
    if (gone) return 'gone';
    if (!e || e.stand === 'nie' || (fine && !e.geprueft)) return 'never';
    if (!fine) return 'failed';
    if (e.alt) return 'old';
    if (toDo) return 'found';
    if (unread) return 'unread';
    return found ? 'wait' : e.gaps.length ? 'part' : 'good';
  }

  // ---------- shared pieces ----------
  const toolButton = (name, label, act, extra) => el('button', { c: 'ico', k: act, a: Object.assign({ type: 'button', 'aria-label': label, title: label, 'data-act': act }, extra) }, [icon(name)]);
  const toolLink = (name, label, href, current) => el('a', { c: 'ico ' + name, k: href, a: { href, 'aria-label': label, title: label, 'aria-current': current ? 'page' : null } }, [icon(name)]);

  /** The bar of the library: its drawer's button on a narrow screen, then the way home. place: the project in front instead. */
  const libHead = ({ open, place, words }) => el('div', { c: 'lhead', k: 'lhead' }, [
    el('button', { c: 'tool menu', k: 'menu', a: { type: 'button', 'data-act': 'drawer', 'aria-label': open ? 'Projekte schließen' : 'Projekte öffnen', 'aria-expanded': String(open), 'aria-controls': 'drawer' } }, [icon(open ? 'x' : 'rows')]),
    // a project in this bar already stands there with its own name: then only the house, never two names side by side
    place ? el('a', { c: 'tool', k: 'house', a: { href: '/', 'aria-label': 'Zur Übersicht', title: 'Zur Übersicht' } }, [icon('home')]) : el('a', { c: 'brand2', k: 'brand', a: { href: '/', 'aria-label': 'Projuvo, zur Übersicht' } }, [
      el('img', { c: 'only-hell', k: 'h', a: { src: words ? words[0] : '/_seite/wordmark-light-bg.svg', alt: '', width: '112', height: '32' } }),
      el('img', { c: 'only-dunkel', k: 'd', a: { src: words ? words[1] : '/_seite/anmelden/wordmark-dark-bg.svg', alt: '', width: '112', height: '32' } })]),
    place || null]);

  // ---------- keeping the page still while it updates ----------
  const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-k') : null);
  function patch(old, fresh) {
    if (old.nodeType !== 1) {
      if (old.nodeValue !== fresh.nodeValue) old.nodeValue = fresh.nodeValue;
      return;
    }
    for (const a of [...old.attributes]) if (a.name !== 'style' && !fresh.hasAttribute(a.name)) old.removeAttribute(a.name);
    for (const a of [...fresh.attributes]) if (a.name !== 'style' && old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
    // a style attribute may not be written under the policy of the server; these are the only values in use
    if (fresh.style) {
      for (const name of ['flex-grow', '--w', '--iw', '--ih', '--x', '--y', '--c1', '--c2', '--air']) {
        const value = fresh.style.getPropertyValue(name);
        if (old.style.getPropertyValue(name) !== value) old.style.setProperty(name, value);
      }
    }
    children(old, fresh);
  }
  /** Brings the children of old in line with fresh while keeping existing nodes (focus, scroll, loaded pictures). */
  function children(old, fresh) {
    const want = [...fresh.childNodes];
    const keys = new Set(want.map(keyOf).filter(Boolean));
    for (const n of [...old.childNodes]) { const k = keyOf(n); if (k && !keys.has(k)) n.remove(); }
    want.forEach((w, i) => {
      const cur = old.childNodes[i] || null;
      const k = keyOf(w);
      if (cur && cur.nodeName === w.nodeName && keyOf(cur) === k) { patch(cur, w); return; }
      const found = k && [...old.childNodes].find((n) => keyOf(n) === k && n.nodeName === w.nodeName);
      if (found) { old.insertBefore(found, cur); patch(found, w); } else old.insertBefore(w, cur);
    });
    while (old.childNodes.length > want.length) old.lastChild.remove();
  }

  // ---------- slim scrollbars that take no room ----------
  /**
   * The thumbs lie in "holder"; "find" gives the boxes that scroll inside, the page has one of its own.
   */
  function scrollbars(holder, find) {
    function make(box) {
      const thumb = el('div', { c: 'thumb', a: { 'aria-hidden': 'true' } });
      let timer = 0, drag = null;
      const size = () => (box
        ? { view: box.clientHeight, full: box.scrollHeight, at: box.scrollTop, rect: box.getBoundingClientRect() }
        : { view: innerHeight, full: root.scrollHeight, at: scrollY, rect: null });
      const to = (y) => { if (box) box.scrollTop = y; else scrollTo(0, y); };
      function place() {
        const s = size();
        if (s.full <= s.view + 1 || (box && !box.isConnected)) { thumb.classList.add('none'); return false; }
        const h = Math.max(36, s.view * s.view / s.full);
        const y = (s.rect ? s.rect.top : 0) + s.at * (s.view - h) / (s.full - s.view);
        thumb.classList.remove('none');
        thumb.style.height = h + 'px';
        thumb.style.top = y + 'px';
        thumb.style.left = s.rect ? (s.rect.right - 9) + 'px' : '';
        return true;
      }
      function show() {
        if (!place()) return;
        thumb.classList.add('show');
        clearTimeout(timer);
        timer = setTimeout(() => { if (!drag) thumb.classList.remove('show'); }, 900);
      }
      thumb.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, at: size().at }; thumb.setPointerCapture(e.pointerId); e.preventDefault(); });
      thumb.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const s = size();
        to(drag.at + (e.clientY - drag.y) * (s.full - s.view) / Math.max(1, s.view - thumb.offsetHeight));
      });
      thumb.addEventListener('pointerup', () => { drag = null; show(); });
      holder.append(thumb);
      return { box, thumb, place, show };
    }
    const page = make(null);
    const inner = new Map();
    function place() {
      const boxes = find();
      for (const [box, bar] of inner) if (!boxes.includes(box)) { bar.thumb.remove(); inner.delete(box); }
      for (const box of boxes) {
        if (inner.has(box)) continue;
        const bar = make(box);
        inner.set(box, bar);
        box.addEventListener('scroll', bar.show, { passive: true });
      }
      page.place();
      inner.forEach((bar) => bar.place());
    }
    addEventListener('scroll', () => { page.show(); inner.forEach((bar) => bar.place()); }, { passive: true });
    addEventListener('mousemove', (e) => {
      if (e.clientX > innerWidth - 24) page.show();
      inner.forEach((bar, box) => {
        if (!box.isConnected) return;
        const r = box.getBoundingClientRect();
        if (e.clientX > r.right - 24 && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) bar.show();
      });
    });
    return { place };
  }

  return { svg, icon, el, fixed, stateSign, str, list, count, pad2, clock, hrefOf, safeDecode, byName, sign, picturesSettled, pictures: () => pictureCount, look, emblem, naming, branded, picture, paintColours, coloured, mini,
    mockupNumbers, waitsOf, verdict, toolButton, toolLink, libHead, children, scrollbars };
};
