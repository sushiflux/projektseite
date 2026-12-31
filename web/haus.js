// Dresses the Mockup-Zentrale when Projuvo serves it: the look of the site (zentrale.css), the bar with the
// house, the step back to the project, gear, info and the theme switch, one theme for the whole site, the words of the
// site for the states, what each mockup is about, and large cards for what is open or in progress with small lines for
// what is finished. The web server adds this file to the page; the files of the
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
  const svg = (d) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">' + d + '</svg>';
  const HOUSE = svg('<path d="M3 11.5L12 4l9 7.500"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>');
  const LEFT = svg('<path d="M19 12H6M11 6.5L5.5 12l5.5 5.5"/>');
  const INFO = svg('<circle cx="12" cy="12" r="9"/><path d="M12 11.5v4.5"/><path d="M12 8h.01" stroke-width="2.4"/>');
  const CHEVRON = svg('<path d="M9 6l6 6-6 6"/>');
  const GEAR = svg('<path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.5 1.1c1.6-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1.1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1.1 2.5c.9 1.6-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.5 1.1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1.1c-1.6.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1.1-2.5c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.6.8-3.3 2.4-2.4 1 .6 2.3.1 2.5-1.1z" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3"/>');

  const data = window.ZENTRALE_DATA || {};
  const config = data.config || {};

  // ---------- the look, without the old one showing first ----------
  const fit = () => { window.dispatchEvent(new Event('resize')); }; // the Zentrale evens its tiles on resize
  if (!document.querySelector('link[rel=stylesheet][href="/_seite/zentrale.css"]')) {
    const hide = document.createElement('style');
    hide.textContent = 'html.ps-wait body{visibility:hidden}';
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/_seite/zentrale.css';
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
  const remember = () => { document.cookie = 'clr-mode=' + shown() + '; path=/; max-age=31536000; SameSite=Strict'; };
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
  follow();
  new MutationObserver(remember).observe(root, { attributes: true, attributeFilter: ['data-m'] });
  window.addEventListener('pageshow', follow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') follow(); });

  // ---------- the bar ----------
  function projectName() {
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

  let parts = null;
  function build() {
    // data-tip is the tooltip the Zentrale draws itself
    const tip = (href, label, drawing, cls) => node('a', cls, { href, 'aria-label': label, 'data-tip': label }, [drawn(drawing)]);
    const haus = node('div', 'ps-haus', null, [tip('/', 'Alle Projekte', HOUSE, 'ps-home'),
      node('a', 'ps-project', { href: '/' + at[1] + '/' }, [drawn(LEFT), node('span', '', null, [projectName()])])]);
    // the logo of the project, where it has one; its slot is kept until it is known
    const logo = node('img', '', { src: '/' + at[1] + '/_marke/logo-dunkel', alt: '' });
    logo.addEventListener('error', () => logo.remove());
    const title = node('a', 'ps-title', { href: '#/' }, [logo, node('span', '', null, ['Mockups'])]);
    const tools = node('div', 'ps-tools', null, [tip('/einstellungen/', 'Einstellungen', GEAR), tip('/_seite/ueber.html', 'Über Projuvo', INFO)]);
    return [haus, title, tools, node('span', 'ps-break', { 'aria-hidden': 'true' })];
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

  // ---------- open and in progress large, finished small ----------
  // Only the tiles of a current Zentrale are rearranged; an older one with its own list stays as it is. Nothing of the
  // Zentrale is taken away: what is added stands beside it, and the style sheet hides what it replaces.
  const BANDS = { offen: ['Offen', 'wartet auf dich'], bau: ['In Arbeit', 'entschieden, wird noch gebaut'] };
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const topicOf = (name) => topics.find((t) => t && t.topic === name) || {};
  const dateOf = (t) => /^(\d{4})-(\d\d)-(\d\d)/.exec(String(t.chosenDate || t.date || ''));
  const longDate = (m) => (m && MONTHS[m[2] - 1] ? Number(m[3]) + '. ' + MONTHS[m[2] - 1] + ' ' + m[1] : '');
  const shortDate = (m) => (m ? m[3] + '.' + m[2] + '.' + m[1] : '');
  const textOf = (e) => (e ? e.textContent.trim() : '');
  /** A copy of what stands in an element, so that the marks of a search come with it. */
  const copyOf = (e) => [...e.childNodes].map((n) => n.cloneNode(true));
  const chip = () => node('i', 'ps-chip', { 'aria-hidden': 'true' });

  // which finished lines are unfolded: kept for this tab, so it survives a redraw and a reload
  const KEY = 'projektseite-zeilen:' + location.pathname;
  const unfolded = new Set();
  try { for (const x of JSON.parse(sessionStorage.getItem(KEY) || '[]')) unfolded.add(String(x)); } catch (e) { /* storage refused */ }
  const keepUnfolded = () => { try { sessionStorage.setItem(KEY, JSON.stringify([...unfolded])); } catch (e) { /* stays in memory */ } };

  /** A card for what is open or in progress: its state on top, then which mockup it is; the date and "Öffnen" at the end. */
  function card(tile, state) {
    const link = tile.querySelector(':scope > a'), foot = link && link.querySelector('.tf');
    if (!foot) return;
    const [word, more] = BANDS[state], topic = topicOf(tile.dataset.topic);
    link.prepend(node('span', 'ps-band', null, [chip(), node('b', '', null, [word]), node('span', '', null, [more])]));
    const date = longDate(dateOf(topic));
    if (state === 'offen') {
      const where = foot.querySelector('.tw');
      if (where && date) where.append(node('span', 'ps-date', null, [date]));
    } else foot.append(node('span', 'btn ps-go', { 'aria-hidden': 'true' }, ['Öffnen']));
    tile.classList.add('ps-card');
  }

  /** A finished mockup: one small line; a click shows its text and the way to open it. */
  function fold(tile, index) {
    const link = tile.querySelector(':scope > a'), title = link && link.querySelector('.th');
    if (!title) return;
    const name = tile.dataset.topic, topic = topicOf(name), date = dateOf(topic);
    const number = textOf(link.querySelector('.tn b')), said = textOf(link.querySelector('.st > span'));
    const bare = /^Mockup\s+(\d+)$/.exec(number);
    const head = node('button', 'ps-line', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'ps-more-' + index }, [
      node('b', '', null, bare ? [node('span', 'ps-sr', null, ['Mockup ']), bare[1]] : [number]),
      node('span', 'ps-name', null, copyOf(title)),
      node('span', 'ps-when', null, [shortDate(date) || textOf(link.querySelector('.td'))]),
      drawn(CHEVRON)]);
    const about_ = String(topic.about || topic.note || '').trim(), chosen = String(topic.chosen || '').trim();
    // "fertig" is said by the heading above; only what differs from it, such as "verworfen", is repeated here
    const meta = [number, textOf(link.querySelector('.tn > span')), longDate(date), /^fertig$/i.test(said) ? '' : said].filter(Boolean).join(' · ');
    const panel = node('div', 'ps-more', { id: 'ps-more-' + index }, [
      node('p', 'ps-meta', null, [meta]),
      about_ ? node('p', '', null, [about_]) : null,
      chosen && chosen !== about_ ? node('p', 'ps-chosen', null, [node('b', '', null, ['Gewählt']), node('span', '', null, [chosen])]) : null,
      node('a', 'btn ps-open', { href: link.getAttribute('href') }, ['Mockup öffnen'])].filter(Boolean));
    const show = (on) => {
      head.setAttribute('aria-expanded', String(on));
      panel.hidden = !on;
    };
    head.addEventListener('click', () => {
      const on = head.getAttribute('aria-expanded') !== 'true';
      if (on) unfolded.add(name); else unfolded.delete(name);
      keepUnfolded();
      show(on);
    });
    show(unfolded.has(name));
    tile.append(head, panel);
    tile.classList.add('ps-lined');
    tile.dataset.psAt = String(index);
  }

  /** The finished lines in columns of their own, so that an unfolded text only pushes down its own column. */
  const COLUMN_WIDTH = 420;
  function columns() {
    for (const section of document.querySelectorAll('#app .grp.g-fertig')) {
      const lines = [...section.querySelectorAll('.tile.ps-lined')].sort((a, b) => a.dataset.psAt - b.dataset.psAt);
      if (!lines.length) continue;
      const n = Math.max(1, Math.min(lines.length, Math.floor((section.clientWidth + 12) / (COLUMN_WIDTH + 12))));
      const old = section.querySelector(':scope > .ps-cols');
      if (old && old.children.length === n) continue;
      const focused = old && old.contains(document.activeElement) ? document.activeElement : null;
      const per = Math.ceil(lines.length / n);
      const box = node('div', 'ps-cols', null, Array.from({ length: n }, (x, i) => node('ol', 'ps-col', null, lines.slice(i * per, (i + 1) * per))));
      if (old) old.replaceWith(box); else section.append(box);
      if (focused) focused.focus({ preventScroll: true });
    }
  }
  window.addEventListener('resize', columns);

  function weigh() {
    document.querySelectorAll('#app .tiles > .tile[data-topic]').forEach((tile, index) => {
      if (tile.classList.contains('ps-card') || tile.classList.contains('ps-lined')) return;
      if (tile.classList.contains('s-offen')) card(tile, 'offen');
      else if (tile.classList.contains('s-bau')) card(tile, 'bau');
      else if (tile.classList.contains('s-fertig')) fold(tile, index);
    });
    columns();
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
