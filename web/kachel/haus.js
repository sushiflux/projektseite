// Dresses the Mockup-Zentrale when Projuvo serves it: the look of the site (zentrale.css), the bar with the
// house, the step back to the project, gear, info and the theme switch, one theme for the whole site, the words of the
// site for the states, what each mockup is about, and tiles without pictures with the state on top. The web server
// adds this file to the page; the files of the
// Zentrale are not changed and it looks as before when opened from disk. No dependencies.
(function () {
  'use strict';
  if (window.projektseiteHaus) return;
  window.projektseiteHaus = true;
  // inside a frame, or as a view within a question, the Zentrale around it already has the house
  if (window.top !== window.self || new URLSearchParams(location.search).get('zentrale') === '1') return;
  const at = /^\/([^/]+)\/mockups(\/|$)/.exec(location.pathname);
  if (!at) return;

  const root = document.documentElement;
  // the folder of the project, named by the web server in the line that loads this file
  const folder = (document.currentScript && document.currentScript.getAttribute('data-projekt')) || '';
  const svg = (d) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">' + d + '</svg>';
  const HOUSE = svg('<path d="M3 11.5L12 4l9 7.500"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>');
  const INFO = svg('<circle cx="12" cy="12" r="9"/><path d="M12 11.5v4.5"/><path d="M12 8h.01" stroke-width="2.4"/>');
  const CHEVRON = svg('<path d="M9 6l6 6-6 6"/>');
  const GEAR = svg('<path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.5 1.1c1.6-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1.1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1.1 2.5c.9 1.6-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.5 1.1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1.1c-1.6.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1.1-2.5c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.6.8-3.3 2.4-2.4 1 .6 2.3.1 2.5-1.1z" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3"/>');

  const data = window.ZENTRALE_DATA || {};
  const config = data.config || {};

  // ---------- the look, without the old one showing first ----------
  const fit = () => { window.dispatchEvent(new Event('resize')); }; // the Zentrale evens its tiles on resize
  if (!document.querySelector('link[rel=stylesheet][href="/_seite/kachel/zentrale.css"]')) {
    const hide = document.createElement('style');
    hide.textContent = 'html.ps-wait body{visibility:hidden}';
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/_seite/kachel/zentrale.css';
    const show = () => {
      root.classList.remove('ps-wait');
      fit();
      if (document.fonts) document.fonts.ready.then(fit);
    };
    sheet.addEventListener('load', show);
    sheet.addEventListener('error', show);
    root.classList.add('ps-wait');
    setTimeout(show, 1000);
    document.head.append(hide, sheet);
  }

  // ---------- one theme for the whole site: the cookie of Projuvo ----------
  const shown = () => (root.dataset.m === 'dark' ? 'dark' : 'light');
  const chosen = () => (/(?:^|; )clr-mode=(light|dark)(?:;|$)/.exec(document.cookie) || [])[1];
  const write = (mode) => { document.cookie = 'clr-mode=' + mode + '; path=/; max-age=31536000; SameSite=Strict'; };
  // where the mockups have an address of their own (heim.js), the site is another one: links lead there, and it hears of a switch
  const heim = window.projuvoHeim, site = heim ? heim.haupt : '';
  const remember = () => { const before = chosen(), now = shown(); write(now); if (heim && before && before !== now) heim.sagen(now); };
  function follow() {
    const want = chosen();
    // an address that asks for a mode wins for this visit
    if (new URLSearchParams(location.search).get('m')) return;
    if (!want) { remember(); return; }
    if (want === shown()) return;
    // the switch of the Zentrale also remembers it there and draws anew
    const button = document.querySelector('#app > header.top > .mode') || document.querySelector('#app > header.top .seg button[data-m="' + want + '"]');
    if (!button) { root.dataset.m = want; return; }
    button.click();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }
  const ask = () => { follow(); if (heim) heim.fragen((mode) => { if (mode !== chosen()) { write(mode); follow(); } }); };
  ask();
  new MutationObserver(remember).observe(root, { attributes: true, attributeFilter: ['data-m'] });
  window.addEventListener('pageshow', (e) => { if (e.persisted) ask(); else follow(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ask(); });

  // ---------- the bar ----------
  function projectName() {
    if (folder) return folder;
    if (typeof config.name === 'string' && config.name.trim()) return config.name;
    let slug = at[1];
    try { slug = decodeURIComponent(slug); } catch (e) { /* keep it as it is */ }
    return slug.charAt(0).toUpperCase() + slug.slice(1);
  }
  function drawn(drawing) {
    const holder = document.createElement('template');
    holder.innerHTML = drawing; // fixed drawings of this file only
    return holder.content.firstChild;
  }
  function node(tag, cls, attributes, kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const name of Object.keys(attributes || {})) e.setAttribute(name, attributes[name]);
    e.append(...(kids || []).filter(Boolean));
    return e;
  }

  // ---------- logo and name of the project, as in the head of its other pages ----------
  /** The sign and the measures, shared with the other pages. Without them the name alone stands there. */
  const shared = () => new Promise((done) => {
    if (window.projuvoMarke) { done(window.projuvoMarke); return; }
    const script = document.createElement('script');
    script.src = '/_seite/marke.js';
    script.onload = () => done(window.projuvoMarke);
    script.onerror = () => done(null);
    document.head.append(script);
  });
  const picture = (src) => new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
  /** One link back to the project: its logo or sign, then its wordmark or its name. */
  function brand() {
    const name = projectName(), back = 'Zurück zu ' + name, base = '/' + at[1] + '/_marke/';
    const link = node('a', 'ps-project', { href: site + '/' + at[1] + '/', 'aria-label': back, title: back }, [node('span', 'ps-nm', null, [name])]);
    Promise.all([shared(), picture(base + 'logo-hell'), picture(base + 'logo-dunkel'), picture(base + 'wortmarke-dunkel')]).then(([marks, light, dark, word]) => {
      if (!marks) return;
      const slot = (img, kind) => {
        const box = img && marks.ink(img);
        if (!box) return null;
        // not "brand": the Zentrale has a class of that name
        const holder = node('span', 'ps-art ' + kind, null, [node('img', '', { src: img.getAttribute('src'), alt: '' })]);
        const set = marks.place(box, kind);
        for (const key of Object.keys(set)) holder.style.setProperty(key, set[key].toFixed(4));
        return holder;
      };
      // a logo counts where there is one for light and for dark ground; the bar takes the one for dark ground
      const logo = light ? slot(dark, 'logo') : null, words = slot(word, 'word');
      link.replaceChildren(...[logo || (words ? null : drawn(marks.sign(name))), words || node('span', 'ps-nm', null, [name])].filter(Boolean));
    });
    return link;
  }

  let parts = null;
  function build() {
    // data-tip is the tooltip the Zentrale draws itself
    const tip = (href, label, drawing, cls) => node('a', cls, { href, 'aria-label': label, 'data-tip': label }, [drawn(drawing)]);
    // house, project, then the page as a place inside it
    const haus = node('div', 'ps-haus', null, [tip(site + '/', 'Alle Projekte', HOUSE, 'ps-home'), node('div', 'ps-way', null, [brand(),
      node('span', 'ps-sep', { 'aria-hidden': 'true' }, [drawn(CHEVRON)]), node('span', 'ps-title', null, ['Mockups'])])]);
    const tools = node('div', 'ps-tools', null, [tip(site + '/einstellungen/', 'Einstellungen', GEAR), tip(site + '/_seite/ueber.html', 'Über Projuvo', INFO)]);
    return [haus, tools, node('span', 'ps-break', { 'aria-hidden': 'true' })];
  }

  /** The Zentrale empties its bar on every step, so the same nodes are put back. */
  function place() {
    const bar = document.querySelector('#app > header.top');
    if (!bar) return;
    if (!parts) parts = build();
    if (bar.firstChild !== parts[0]) bar.prepend(...parts);
  }

  // ---------- the words of the site, and what a mockup is about ----------
  const BUILD = 'Im Bau', WORK = 'In Arbeit';
  /** Headings read "In Arbeit"; the state on a mockup is written small, as in the rest of the site. */
  function rename(el, small) {
    for (const text of el.childNodes) {
      if (text.nodeType !== 3) continue;
      let value = text.nodeValue.split(BUILD).join(WORK);
      if (small) value = value.replace(/^(Offen|In Arbeit|Fertig)\b/, (word) => word.charAt(0).toLowerCase() + word.slice(1));
      if (value !== text.nodeValue) text.nodeValue = value;
    }
  }
  function words() {
    // the start of the Zentrale is the page "Mockups", in the path and for a reader of the page
    for (const el of document.querySelectorAll('#app .path li:first-child a, #app .db > h1')) {
      for (const text of el.childNodes) if (text.nodeType === 3 && text.nodeValue === 'Übersicht') text.nodeValue = 'Mockups';
    }
    for (const el of document.querySelectorAll('#app .seg a, #app .grp h2, #app .path a, #app .path .now')) rename(el);
    for (const el of document.querySelectorAll('#app .seg a[aria-label*="' + BUILD + '"], #app .grp[aria-label="' + BUILD + '"]')) relabel(el);
    for (const el of document.querySelectorAll('#app .st > span')) rename(el, true);
  }
  const relabel = (el) => el.setAttribute('aria-label', el.getAttribute('aria-label').split(BUILD).join(WORK));
  const topics = Array.isArray(data.topics) ? data.topics : [];
  /** What the mockup is about and what it contains, below its title: the data of the Zentrale says it. */
  function about() {
    let added = false;
    for (const tile of document.querySelectorAll('#app .tiles .tile[data-topic]')) {
      if (tile.querySelector('.ps-about')) continue;
      const topic = topics.find((t) => t && t.topic === tile.dataset.topic);
      const text = String((topic && (topic.about || topic.note)) || '').trim();
      const title = tile.querySelector('.th'), said = tile.querySelector('.tx');
      // the tile may already say exactly this
      if (!text || !title || (said && said.textContent.includes(text))) continue;
      title.after(node('span', 'ps-about', null, [text]));
      added = true;
    }
    if (added) requestAnimationFrame(fit);
  }

  // ---------- the tiles: no picture, the state on top, then which mockup it is ----------
  // Only the tiles of a current Zentrale are dressed; an older one with its own list stays as it is. Nothing of the
  // Zentrale is taken away: what is added stands beside it, and the style sheet hides what it replaces.
  const BANDS = { offen: ['Offen', 'wartet auf dich'], bau: ['In Arbeit', 'entschieden, wird noch gebaut'], fertig: ['Fertig', ''] };
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const topicOf = (name) => topics.find((t) => t && t.topic === name) || {};
  const dateOf = (t) => /^(\d{4})-(\d\d)-(\d\d)/.exec(String(t.chosenDate || t.date || ''));
  const longDate = (m) => (m && MONTHS[m[2] - 1] ? Number(m[3]) + '. ' + MONTHS[m[2] - 1] + ' ' + m[1] : '');
  const chip = () => node('i', 'ps-chip', { 'aria-hidden': 'true' });

  function card(tile, state) {
    const link = tile.querySelector(':scope > a'), foot = link && link.querySelector('.tf');
    if (!foot) return;
    let [word, more] = BANDS[state];
    // what differs from plain "fertig", such as "verworfen" or "ersetzt", is said beside it
    if (state === 'fertig') {
      const said = link.querySelector('.st > span');
      more = said ? said.textContent.replace(/^fertig,?\s*/i, '') : '';
    }
    link.prepend(node('span', 'ps-band', null, [chip(), node('b', '', null, [word]), more ? node('span', '', null, [more]) : null]));
    if (state === 'offen') {
      const where = foot.querySelector('.tw'), date = longDate(dateOf(topicOf(tile.dataset.topic)));
      if (where && date) where.append(node('span', 'ps-date', null, [date]));
    } else if (state === 'bau') foot.append(node('span', 'btn ps-go', { 'aria-hidden': 'true' }, ['Öffnen']));
    tile.classList.add('ps-card');
  }

  function weigh() {
    for (const tile of document.querySelectorAll('#app .tiles > .tile[data-topic]:not(.ps-card)')) {
      const state = Object.keys(BANDS).find((k) => tile.classList.contains('s-' + k));
      if (state) card(tile, state);
    }
    // nothing open and nothing in progress, and no search or filter in the way: say so as the rest of the site does
    const calm = document.querySelector('#app .db > .calm');
    if (calm && !calm.querySelector('.ps-alldone') && document.querySelector('#app .grp.g-fertig') && !document.querySelector('#app .grp.g-offen, #app .grp.g-bau')
      && /^#?\/?$/.test(location.hash)) calm.prepend(node('b', 'ps-alldone', null, ['Alles fertig']));
  }

  /** On the page of one mockup its number stands large above the title, as on the cards, and no longer in the small line. */
  function headNumber() {
    const h1 = document.querySelector('#app .mh > h1');
    if (!h1 || h1.querySelector('.ps-no')) return;
    const small = [...h1.parentElement.querySelectorAll(':scope > .meta > span')].find((e) => /^Mockup \d+(?= · |$)/.test(e.textContent));
    if (!small) return;
    const number = /^Mockup \d+/.exec(small.textContent)[0];
    small.textContent = small.textContent.slice(number.length).replace(/^ · /, '');
    h1.prepend(node('span', 'ps-no', null, [number]), ' ');
  }

  function dress() {
    place();
    words();
    about();
    headNumber();
    weigh();
  }
  new MutationObserver(dress).observe(root, { childList: true, subtree: true });
  dress();
})();
